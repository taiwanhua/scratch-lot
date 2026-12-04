import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import {
  ACCOUNTS_KEY,
  UNREDEEMED_PRIZE_STATUS,
  UNREDEEMED_PRIZE_STATUSES,
  type UnredeemedPrizeStatus,
} from "@repo/domain/project/lottery-accounts";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";

export const LOTTERY_UNREDEEMED_PRIZES_COLLECTION = "lottery_unredeemed_prizes";

const OBJECT_ID = MongooseSchema.Types.ObjectId;

/**
 * 銀未兌(客戶回饋 2026-12 B5–B9;正本 `docs/modules/project/accounts.md`「銀未兌」):超過 5,000 的刮刮樂,
 * 店先付錢給客戶、之後拿去銀行領獎。
 *
 * - `orgId` = 分店(照可見範圍讀:分店看自己的、總部看全部)
 * - 稅額與給客戶金額存**實際的**,另存系統算的(`system*`;使用者改過時看得出來,B5)
 * - 扣款(選填):`debitTransactionId` = 同一個交易記的銀行支出「銀未兌」;沖正銀未兌時一起反向
 * - 領獎:`claimTransactionId` = 銀行「兌獎入帳」;沖正那筆入帳 → 回到未領獎、清掉領獎欄位
 * - 刮刮樂編號(選填)上票號鎖(`lottery_ticket_locks`,B7 / M-3);沖正時釋放
 * - 狀態改變用 `version` 條件更新(兩人同時按只有一個成功)
 */
@Schema({ collection: LOTTERY_UNREDEEMED_PRIZES_COLLECTION, timestamps: true })
export class LotteryUnredeemedPrize {
  /** 分店。 */
  @Prop({ type: OBJECT_ID, required: true })
  orgId!: Types.ObjectId;

  /** 日期(使用者選;租戶時區當天 00:00)。不能是已關帳的月份。 */
  @Prop({ type: Date, required: true })
  occurredAt!: Date;

  /** 中獎刮刮樂照片(上傳用途 `UNREDEEMED_PRIZE_PHOTO` 的路徑;私有,讀取經簽名網址)。 */
  @Prop({ type: String, required: true })
  photoPath!: string;

  /** 中獎金額(元,正整數)。 */
  @Prop({ type: Number, required: true, min: 1 })
  prizeAmount!: number;

  /** 所得稅(實際扣的)。 */
  @Prop({ type: Number, required: true, min: 0 })
  incomeTax!: number;

  /** 印花稅(實際扣的)。 */
  @Prop({ type: Number, required: true, min: 0 })
  stampTax!: number;

  /** 給客戶金額(實際付的)。 */
  @Prop({ type: Number, required: true, min: 1 })
  payoutAmount!: number;

  /** 系統算的所得稅(20%,四捨五入到元)。 */
  @Prop({ type: Number, required: true, min: 0 })
  systemIncomeTax!: number;

  /** 系統算的印花稅(0.4%,四捨五入到元)。 */
  @Prop({ type: Number, required: true, min: 0 })
  systemStampTax!: number;

  /** 系統算的給客戶金額(中獎金額 − 系統算的兩項稅額)。 */
  @Prop({ type: Number, required: true, min: 0 })
  systemPayoutAmount!: number;

  /** 遊戲代號 / 本號 / 張號(沒填刮刮樂編號 = 三個都 null)。 */
  @Prop({ type: String, default: null })
  gameCode!: string | null;

  @Prop({ type: String, default: null })
  bookNo!: string | null;

  @Prop({ type: String, default: null })
  ticketNo!: string | null;

  /** 顯示用張編號 `5164-056527-031`;沒填 = null。 */
  @Prop({ type: String, default: null })
  ticketLabel!: string | null;

  /**
   * 這張是不是登記分店持有的(登記當下查;列表「外店」標記,Figma AC-10)。false = 別家店賣出的;
   * 沒填編號 = null。
   */
  @Prop({ type: Boolean, default: null })
  isOwnStore!: boolean | null;

  /** 扣款帳戶(選填;沒選 = 現金另外運來,不記帳)。 */
  @Prop({ type: OBJECT_ID, default: null })
  debitAccountId!: Types.ObjectId | null;

  /**
   * 扣款金額(客戶回饋 2026-12,使用者 12/04 定):銀行支出「銀未兌」記的金額,0 < 扣款金額 ≤ 給客戶金額;
   * 剩下的是店外帶來的現金、不記帳。沒選扣款帳戶 = null;欄位加上前的資料讀成給客戶金額(這批未上線,不補資料)。
   */
  @Prop({ type: Number, default: null })
  debitAmount!: number | null;

  /** 扣款的那筆銀行支出「銀未兌」。 */
  @Prop({ type: OBJECT_ID, default: null })
  debitTransactionId!: Types.ObjectId | null;

  @Prop({
    type: String,
    enum: UNREDEEMED_PRIZE_STATUSES,
    default: UNREDEEMED_PRIZE_STATUS.unclaimed,
  })
  status!: UnredeemedPrizeStatus;

  /** 領獎日期 / 入帳金額 / 入帳帳戶 / 那筆「兌獎入帳」;未領獎 = null。 */
  @Prop({ type: Date, default: null })
  claimedAt!: Date | null;

  @Prop({ type: Number, default: null })
  claimAmount!: number | null;

  @Prop({ type: OBJECT_ID, default: null })
  claimAccountId!: Types.ObjectId | null;

  @Prop({ type: OBJECT_ID, default: null })
  claimTransactionId!: Types.ObjectId | null;

  /** 沖正時間 / 人 / 原因;沒沖正 = null。 */
  @Prop({ type: Date, default: null })
  reversedAt!: Date | null;

  @Prop({ type: OBJECT_ID, default: null })
  reversedBy!: Types.ObjectId | null;

  @Prop({ type: String, default: null })
  reverseReason!: string | null;

  /** 備註(1000 字內)。 */
  @Prop({ type: String, default: null })
  note!: string | null;

  /** 狀態改變的條件更新用(領獎 / 沖正 / 沖正領獎各 +1)。 */
  @Prop({ type: Number, required: true, default: 0 })
  version!: number;

  /** 模組 key(plugin 宣告;本表固定 `accounts`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryUnredeemedPrizeSchema = SchemaFactory.createForClass(
  LotteryUnredeemedPrize,
);

// 列表(新的在前)、營運報表(分店 + 期間)
LotteryUnredeemedPrizeSchema.index({ orgId: 1, occurredAt: -1 });
LotteryUnredeemedPrizeSchema.index({ tenantId: 1, occurredAt: -1 });
// 銀行交易反查(沖正入帳 / 扣款時找回銀未兌)
LotteryUnredeemedPrizeSchema.index({ tenantId: 1, claimTransactionId: 1 });
LotteryUnredeemedPrizeSchema.index({ tenantId: 1, debitTransactionId: 1 });
LotteryUnredeemedPrizeSchema.plugin(baseFieldsPlugin);
// 資料共用 private(ADR-0014):總部看得到分店的靠可見範圍「包含下層」
LotteryUnredeemedPrizeSchema.plugin(tenantScopePlugin, {
  moduleData: true,
  sharing: { mode: "private" },
});
LotteryUnredeemedPrizeSchema.path("moduleKey").default(ACCOUNTS_KEY);
