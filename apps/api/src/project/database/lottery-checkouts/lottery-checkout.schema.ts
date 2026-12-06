import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import {
  CHECKOUT_STATUSES,
  CHECKOUT_STOCKTAKE_MODES,
  CHECKOUT_TYPES,
  type CheckoutDeclaredTotals,
  type CheckoutStatus,
  type CheckoutStocktakeMode,
  type CheckoutType,
  EXPECTED_CASH_ITEM_KINDS,
  type ExpectedCashItemKind,
  STORE_KEY,
} from "@repo/domain/project/lottery";
import {
  CHECKOUT_ADVANCE_DIRECTIONS,
  type CheckoutAdvanceDirection,
} from "@repo/domain/project/lottery-accounts";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";

export const LOTTERY_CHECKOUTS_COLLECTION = "lottery_checkouts";

/** 應有現金一項裡的一筆紀錄(可點回單據:兌獎紀錄、現金流水、撤銷售出申請 / 現金更正單)。 */
export interface CheckoutCashEntry {
  /** 紀錄種類:`redemption` 兌獎紀錄 / `movement` 現金流水 / `submission` 單據 */
  refType: "redemption" | "movement" | "submission";
  refId: Types.ObjectId;
  /** 顯示文字(張編號、單號…) */
  label: string;
  occurredAt: Date;
  /** 帶正負號 */
  amount: number;
}

/** 應有現金的一項(規格 6.9 公式的一項;金額帶正負號)。 */
export interface CheckoutCashItem {
  kind: ExpectedCashItemKind;
  /** 筆數 / 張數 */
  count: number;
  amount: number;
  entries: CheckoutCashEntry[];
}

export interface CheckoutDenominationRow {
  value: number;
  count: number;
}

/** 送出時審核中、會影響這一班現金的單據快照(規格 6.9「⚠ 審核中」)。 */
export interface CheckoutPendingImpact {
  submissionId: Types.ObjectId;
  formKey: string;
  serialNo: string | null;
  amount: number;
}

/** 交班第 ③ 步的客戶代墊款一列(送出時的快照;帳戶名是送出當下的)。 */
export interface CheckoutDeclaredAdvance {
  accountId: Types.ObjectId;
  accountName: string;
  /** `advance` 代墊(客戶欠店)/ `payable` 應付客戶(店欠客戶) */
  direction: CheckoutAdvanceDirection;
  amount: number;
  note: string | null;
}

/**
 * 交班第 ③ 步申報(客戶回饋 2026-12;兩種店都有):台彩投注機的電腦型總銷售 / 總兌獎、運彩機的運動彩券現金結餘
 * (可負數)、這一班贈送總金額、客戶代墊款列。應有現金各項已含它們(`computer_lottery` / `gifts` / `sports_lottery` / `customer_advances`);
 * 這裡留原始數字給檢視頁、報表與核准時記客戶代墊款帳戶。日結、舊資料 = null。
 */
export interface CheckoutDeclared {
  computerSales: number;
  computerRedemptions: number;
  /** 這一班贈送總金額(2026-12-06;應有 `gifts` 項扣掉);加欄位前的資料讀成 0。 */
  giftTotal?: number;
  sportsBalance: number;
  customerAdvances: CheckoutDeclaredAdvance[];
}

/**
 * 一次送出的快照(退回後再送出會改寫結帳單本身,這裡留下每一次的樣子):營運報表依「期末那一刻有效的那一次」
 * 算差額、盤點方式與涵蓋的班(重跑舊報表數字不變;使用者 10/27 定案)。
 */
export interface CheckoutAttempt {
  submittedAt: Date;
  /** 這一次被退回 / 撤回的時間;還沒退回 = null。 */
  returnedAt: Date | null;
  difference: number;
  stocktakeMode: CheckoutStocktakeMode;
  skipReason: string | null;
  /** 日結:這一次涵蓋計算的班。 */
  coveredShiftIds: Types.ObjectId[];
  /** 這一次第 ③ 步申報的合計(營運報表「交班申報」區塊);日結、舊資料 = null。 */
  declared?: CheckoutDeclaredTotals | null;
}

const OBJECT_ID = MongooseSchema.Types.ObjectId;

const ATTEMPT_TYPE = {
  _id: false,
  submittedAt: { type: Date, required: true },
  returnedAt: { type: Date, default: null },
  difference: { type: Number, required: true },
  stocktakeMode: {
    type: String,
    enum: CHECKOUT_STOCKTAKE_MODES,
    required: true,
  },
  skipReason: { type: String, default: null },
  coveredShiftIds: { type: [OBJECT_ID], default: [] },
  declared: {
    type: {
      _id: false,
      computerSales: { type: Number, required: true },
      computerRedemptions: { type: Number, required: true },
      giftTotal: { type: Number, default: 0 },
      sportsBalance: { type: Number, required: true },
      advanceCount: { type: Number, required: true },
      advanceAmount: { type: Number, required: true },
      payableCount: { type: Number, required: true },
      payableAmount: { type: Number, required: true },
    },
    default: null,
  },
};

const ENTRY_TYPE = {
  _id: false,
  refType: {
    type: String,
    enum: ["redemption", "movement", "submission"],
    required: true,
  },
  refId: { type: OBJECT_ID, required: true },
  label: { type: String, default: "" },
  occurredAt: { type: Date, required: true },
  amount: { type: Number, required: true },
};

const ITEM_TYPE = {
  _id: false,
  kind: { type: String, enum: EXPECTED_CASH_ITEM_KINDS, required: true },
  count: { type: Number, default: 0 },
  amount: { type: Number, default: 0 },
  entries: { type: [ENTRY_TYPE], default: [] },
};

const DECLARED_TYPE = {
  _id: false,
  computerSales: { type: Number, required: true },
  computerRedemptions: { type: Number, required: true },
  giftTotal: { type: Number, default: 0 },
  sportsBalance: { type: Number, required: true },
  customerAdvances: {
    type: [
      {
        _id: false,
        accountId: { type: OBJECT_ID, required: true },
        accountName: { type: String, required: true },
        direction: {
          type: String,
          enum: CHECKOUT_ADVANCE_DIRECTIONS,
          required: true,
        },
        amount: { type: Number, required: true },
        note: { type: String, default: null },
      },
    ],
    default: [],
  },
};

const DENOMINATION_TYPE = {
  _id: false,
  value: { type: Number, required: true },
  count: { type: Number, required: true },
};

const PENDING_TYPE = {
  _id: false,
  submissionId: { type: OBJECT_ID, required: true },
  formKey: { type: String, required: true },
  serialNo: { type: String, default: null },
  amount: { type: Number, required: true },
};

/**
 * 結帳單(專案規格 6.9、8.7;正本 `docs/modules/project/store.md`「交班結帳」)。交班精靈 [送出] 時由
 * 結帳確認申請的掛接點在同一個交易建立(一張申請一筆,`submissionId` 唯一;退回後再送出改寫同一筆);
 * 應有現金的各項在送出那一刻從紀錄加總並快照(之後的事後更正不改它)。
 * **日結**(`type = daily`,規格 6.10):沒有收銀點與班次;應有 / 實點 / 差額 / 面額 / 差額原因 / 應有各項記的是
 * **小金庫**;另有涵蓋計算期間、涵蓋的班、存入銀行(完成時才寫銀行「存入」與「存銀行」流水)。
 */
@Schema({ collection: LOTTERY_CHECKOUTS_COLLECTION, timestamps: true })
export class LotteryCheckout {
  /** 分店。 */
  @Prop({ type: OBJECT_ID, required: true })
  orgId!: Types.ObjectId;

  @Prop({ type: String, enum: CHECKOUT_TYPES, required: true })
  type!: CheckoutType;

  @Prop({ type: String, enum: CHECKOUT_STATUSES, required: true })
  status!: CheckoutStatus;

  /** 收銀點與班次(交班才有)。 */
  @Prop({ type: OBJECT_ID, default: null })
  cashPointId!: Types.ObjectId | null;

  @Prop({ type: OBJECT_ID, default: null })
  shiftId!: Types.ObjectId | null;

  /** 盤點方式:沿用 / 現在盤點 / 跳過。 */
  @Prop({ type: String, enum: CHECKOUT_STOCKTAKE_MODES, required: true })
  stocktakeMode!: CheckoutStocktakeMode;

  /** 盤點單(沿用的那一筆,或這張申請自己建立的);跳過 = null。 */
  @Prop({ type: OBJECT_ID, default: null })
  stocktakeId!: Types.ObjectId | null;

  /** 跳過盤點的原因(欄位管理「跳過盤點原因」代碼、名稱快照、說明);報表永久標示「未盤點」。 */
  @Prop({ type: String, default: null })
  skipReasonKey!: string | null;

  @Prop({ type: String, default: null })
  skipReason!: string | null;

  @Prop({ type: String, default: null })
  skipReasonNote!: string | null;

  /** 應有現金的各項明細(送出那一刻的快照)。 */
  @Prop({ type: [ITEM_TYPE], default: [] })
  expectedItems!: CheckoutCashItem[];

  @Prop({ type: Number, required: true })
  expected!: number;

  /**
   * 兌獎合計(客戶回饋 2026-12;交班時輸入台彩投注機的立即型遊戲兌獎金額總計,含已刷條碼登記的):張數店(含轉換中)
   * 交班必填;編號店、日結、舊資料 = null。報表讀取時「未逐張登記的兌獎」= 合計 − 目前歸在這班的已登記(下限 0;M-1),
   * 交班後撤銷 / 補登兌獎只有超過合計的部分算事後更正。
   */
  @Prop({ type: Number, default: null })
  redemptionTotal!: number | null;

  /** 交班第 ③ 步申報(`CheckoutDeclared`);日結、舊資料 = null。 */
  @Prop({ type: DECLARED_TYPE, default: null })
  declared!: CheckoutDeclared | null;

  /** 實點(依面額清點)。 */
  @Prop({ type: [DENOMINATION_TYPE], default: [] })
  denominations!: CheckoutDenominationRow[];

  @Prop({ type: Number, required: true })
  counted!: number;

  /** 差額 = 實點 − 應有。 */
  @Prop({ type: Number, required: true })
  difference!: number;

  /** 差額原因(欄位管理「結帳差額原因」代碼、名稱快照、說明);差額 0 = null。 */
  @Prop({ type: String, default: null })
  diffReasonKey!: string | null;

  @Prop({ type: String, default: null })
  diffReason!: string | null;

  @Prop({ type: String, default: null })
  diffReasonNote!: string | null;

  /** 送出時審核中、會影響這一班現金的單據快照。 */
  @Prop({ type: [PENDING_TYPE], default: [] })
  pendingImpacts!: CheckoutPendingImpact[];

  /** 留給下一班(下一班的期初)。 */
  @Prop({ type: Number, required: true, default: 0 })
  leftForNext!: number;

  /** 接班人;沒有 = null(改由店長審核)。 */
  @Prop({ type: OBJECT_ID, default: null })
  successorId!: Types.ObjectId | null;

  @Prop({ type: OBJECT_ID, default: null })
  submittedBy!: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  submittedAt!: Date;

  /** 第一次送出的時間(退回後再送出不改寫;營運報表依它判斷屬於哪段期間)。 */
  @Prop({ type: Date, default: null })
  firstSubmittedAt!: Date | null;

  /** 每一次送出的快照(依時間;最後一筆 = 現在這一次)。 */
  @Prop({ type: [ATTEMPT_TYPE], default: [] })
  attempts!: CheckoutAttempt[];

  /** 核准完成(已確認)的時間與人。 */
  @Prop({ type: Date, default: null })
  confirmedAt!: Date | null;

  @Prop({ type: OBJECT_ID, default: null })
  confirmedBy!: Types.ObjectId | null;

  /**
   * 最近一次退回 / 撤回的時間(重送時清成 null)。報表「期末那一刻有效的結帳單」用:
   * 期末時已退回、還沒重送的不算(`status = returned` 且 `returnedAt` 早於期末)。
   */
  @Prop({ type: Date, default: null })
  returnedAt!: Date | null;

  /** 日結:涵蓋計算期間(上一次日結送出 至 這次送出;第一次日結 `coveredFrom = null`)。交班 = null。 */
  @Prop({ type: Date, default: null })
  coveredFrom!: Date | null;

  @Prop({ type: Date, default: null })
  coveredTo!: Date | null;

  /** 日結:涵蓋計算的班(送出那一刻;交班結帳送出時間落在涵蓋計算期間的班)。 */
  @Prop({ type: [OBJECT_ID], default: [] })
  coveredShiftIds!: Types.ObjectId[];

  /** 日結:存入銀行的金額(0 = 不存)與帳戶。 */
  @Prop({ type: Number, default: 0 })
  bankDepositAmount!: number;

  @Prop({ type: OBJECT_ID, default: null })
  bankAccountId!: Types.ObjectId | null;

  /** 日結完成時寫的銀行「存入」與「存銀行」流水(沒存 = null)。 */
  @Prop({ type: OBJECT_ID, default: null })
  bankTransactionId!: Types.ObjectId | null;

  @Prop({ type: OBJECT_ID, default: null })
  bankMovementId!: Types.ObjectId | null;

  /** 結帳確認申請的提交 id(一張申請一筆)。 */
  @Prop({ type: OBJECT_ID, required: true })
  submissionId!: Types.ObjectId;

  /** 狀態改變的條件更新(送出 / 退回 / 完成各 +1)。 */
  @Prop({ type: Number, required: true, default: 0 })
  version!: number;

  /** 模組 key(plugin 宣告;本表固定 `store`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryCheckoutSchema =
  SchemaFactory.createForClass(LotteryCheckout);

LotteryCheckoutSchema.index({ submissionId: 1 }, { unique: true });
LotteryCheckoutSchema.index({ orgId: 1, submittedAt: -1 });
LotteryCheckoutSchema.index({ shiftId: 1, submittedAt: -1 });
// 日結:這家店最近一張日結(涵蓋計算期間的起點、小金庫起算點、第一班的判斷)
LotteryCheckoutSchema.index({ orgId: 1, type: 1, coveredTo: -1 });
LotteryCheckoutSchema.plugin(baseFieldsPlugin);
// 資料共用 private(ADR-0014):總部看得到分店的結帳靠可見範圍「包含下層」
LotteryCheckoutSchema.plugin(tenantScopePlugin, {
  moduleData: true,
  sharing: { mode: "private" },
});
LotteryCheckoutSchema.path("moduleKey").default(STORE_KEY);
