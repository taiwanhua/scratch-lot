import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { LotteryAccountsRefModel } from "../../accounts/models/lottery-bank-account.model";

/** 收銀點標題列上的那一班(開著的)。 */
@ObjectType("LotteryStoreShift")
export class LotteryStoreShiftModel {
  @Field(() => ID)
  id!: string;

  @Field(() => LotteryAccountsRefModel)
  cashPoint!: LotteryAccountsRefModel;

  /** 負責人(開班的人)。 */
  @Field(() => LotteryAccountsRefModel)
  openedBy!: LotteryAccountsRefModel;

  @Field(() => GraphQLISODateTime)
  openedAt!: Date;

  /** 負責人是操作者本人。 */
  @Field(() => Boolean)
  isMine!: boolean;

  @Field(() => Int)
  openingFloat!: number;

  /** 抽屜目前的應有現金(`expectedDrawerCash`)。 */
  @Field(() => Int)
  expectedCash!: number;

  /** 本班已售張數(售出 − 撤銷)。 */
  @Field(() => Int)
  soldCount!: number;

  /** 本班已售金額(售出 − 撤銷)。 */
  @Field(() => Int)
  soldAmount!: number;

  /** 開班時選「沒有排班(臨時代班)」:畫面標「未對應排班」。 */
  @Field(() => Boolean)
  unmatchedEntry!: boolean;
}

/** 看板卡片:某本 × 某收銀點的檯面。 */
@ObjectType("LotteryStoreBoardBook")
export class LotteryStoreBoardBookModel {
  @Field(() => ID)
  bookId!: string;

  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  /** 遊戲顏色(標籤色票代號;沒設 = null)。 */
  @Field(() => String, { nullable: true })
  color!: string | null;

  /** 面額(單張金額)。 */
  @Field(() => Int)
  unitPrice!: number;

  /** 本號 7 位。 */
  @Field(() => String)
  bookNo!: string;

  /** 剩餘(這個收銀點檯面上未售的張)。 */
  @Field(() => Int)
  remaining!: number;

  /** 總張數(這本放在這個收銀點的張,不含跳號)。 */
  @Field(() => Int)
  total!: number;

  /** 今日售出(租戶時區的今天)。 */
  @Field(() => Int)
  soldToday!: number;

  /** 剩很少的提示。 */
  @Field(() => Boolean)
  isLowStock!: boolean;

  /**
   * 批購甲類的顯示名稱「姓名 #證號」:沒有批購甲類(期初建檔沒填)= null;
   * 有但操作者看不到(甲類沒共用給讀者的分店)= 空字串,畫面寫「(看不到)」。
   */
  @Field(() => String, { nullable: true })
  purchaseDealerName!: string | null;

  /** 合格銷售(這家店):`qualified` / `unqualified` / `unknown`;依現在的關係,看不到甲類照樣判斷。 */
  @Field(() => String)
  saleEligibility!: string;
}

/** 張數店看板一個收銀點的一個遊戲合計「遊戲名 · 剩 N 張 · M 本」(張數店規格 13.2;精確,不標「約」)。 */
@ObjectType("LotteryStoreGameTotal")
export class LotteryStoreGameTotalModel {
  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  /** 這個收銀點這個遊戲的未售張數(各本剩餘相加)。 */
  @Field(() => Int)
  remaining!: number;

  /** 幾本。 */
  @Field(() => Int)
  bookCount!: number;
}

/** 看板的一個收銀點(依排序)。 */
@ObjectType("LotteryStoreCashPoint")
export class LotteryStoreCashPointModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String)
  positionKey!: string;

  /** 開著的班;未開班 = null。 */
  @Field(() => LotteryStoreShiftModel, { nullable: true })
  shift!: LotteryStoreShiftModel | null;

  @Field(() => [LotteryStoreBoardBookModel])
  books!: LotteryStoreBoardBookModel[];

  /** 每個遊戲的合計(依遊戲代號;`books` 同遊戲的本排在一起)。 */
  @Field(() => [LotteryStoreGameTotalModel])
  gameTotals!: LotteryStoreGameTotalModel[];
}

/** 看板的補點編號提醒。 */
@ObjectType("LotteryStoreRenumber")
export class LotteryStoreRenumberModel {
  /** 依「補點編號提醒」的週期到了 */
  @Field(() => Boolean)
  due!: boolean;

  /** 上次補點編號核准;沒做過 = null */
  @Field(() => GraphQLISODateTime, { nullable: true })
  lastRenumberAt!: Date | null;
}

/** 看板(一家店)。 */
@ObjectType("LotteryStoreBoard")
export class LotteryStoreBoardModel {
  @Field(() => LotteryAccountsRefModel)
  org!: LotteryAccountsRefModel;

  /** 啟用中的收銀點(依排序、名稱)。 */
  @Field(() => [LotteryStoreCashPointModel])
  cashPoints!: LotteryStoreCashPointModel[];

  /** 操作者在這家店開著的班(頂部「你開著的班」)。 */
  @Field(() => [LotteryStoreShiftModel])
  myOpenShifts!: LotteryStoreShiftModel[];

  /** 小金庫目前的應有(出庫視窗顯示)。 */
  @Field(() => Int)
  vaultExpected!: number;

  /**
   * 這家店實際的盤點制度(`numbered` / `count` / `converting`;張數店規格 14.2):張數店與轉換中顯示遊戲合計、
   * 卡片剩餘標「約」、虛線格子;只有張數店有 [依張數標記售出]。
   */
  @Field(() => String)
  countMode!: string;

  /**
   * 進行中的全店重刷(`gameId` = 那個遊戲)或補點編號(`gameId` = null)(張數店規格 5.6、8.5;14.2 `movePause`):
   * 看板的 [刷條碼移櫃] [依張數移櫃] 變灰。後端移櫃一律再檢查。
   */
  @Field(() => [LotteryStoreMovePauseModel])
  movePauses!: LotteryStoreMovePauseModel[];

  /**
   * 補點編號提醒(張數店規格第 10 節、13.2;張數店與轉換中才有,編號店 = null):週期到了 → 看板頂部
   * 「建議補點編號(上次 MM/DD)」。
   */
  @Field(() => LotteryStoreRenumberModel, { nullable: true })
  renumber!: LotteryStoreRenumberModel | null;
}

/** 暫停移櫃的一筆(`gameId` = null:補點編號,全部遊戲暫停)。 */
@ObjectType("LotteryStoreMovePause")
export class LotteryStoreMovePauseModel {
  @Field(() => ID, { nullable: true })
  gameId!: string | null;
}

@ObjectType()
export class LotteryStoreBoardPayload {
  @Field(() => LotteryStoreBoardModel)
  item!: LotteryStoreBoardModel;
}

/** 排班填進的一筆執行任務(職責 + 任務內容 + 人力需求的崗位)。 */
@ObjectType("LotteryStoreEntryTask")
export class LotteryStoreEntryTaskModel {
  /** `leader` 負責 / `helper` 協同 */
  @Field(() => String)
  role!: string;

  @Field(() => String)
  taskKey!: string;

  @Field(() => String)
  positionKey!: string;
}

/** 開班 / 改對應排班可以選的一筆排班(已發布)。 */
@ObjectType("LotteryStoreEntryOption")
export class LotteryStoreEntryOptionModel {
  @Field(() => ID)
  id!: string;

  @Field(() => GraphQLISODateTime)
  startAt!: Date;

  @Field(() => GraphQLISODateTime)
  endAt!: Date;

  /** 範本簡稱;未套用範本 = null。 */
  @Field(() => String, { nullable: true })
  shortName!: string | null;

  @Field(() => [LotteryStoreEntryTaskModel])
  tasks!: LotteryStoreEntryTaskModel[];

  /** 收銀點崗位那一筆任務(寫進任務快照的);對不到 = null(崗位不一致)。 */
  @Field(() => LotteryStoreEntryTaskModel, { nullable: true })
  snapshot!: LotteryStoreEntryTaskModel | null;

  /** 已打這一班的上班卡。 */
  @Field(() => Boolean)
  hasStartPunch!: boolean;
}

/** 開班視窗要的資料(規格 6.2、6.6、14.9)。 */
@ObjectType("LotteryStoreOpenShiftForm")
export class LotteryStoreOpenShiftFormModel {
  @Field(() => LotteryAccountsRefModel)
  cashPoint!: LotteryAccountsRefModel;

  @Field(() => String)
  positionKey!: string;

  /** `first` 第一班(可從小金庫領零用金)/ `handover` 上一班留給下一班。 */
  @Field(() => String)
  plan!: string;

  /** 上一班留給下一班(`handover` 時的期初)。 */
  @Field(() => Int)
  handoverAmount!: number;

  /** 上一班的負責人與結束時間(`handover` 時顯示來源)。 */
  @Field(() => LotteryAccountsRefModel, { nullable: true })
  previousOpenedBy!: LotteryAccountsRefModel | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  previousClosedAt!: Date | null;

  /** 第一班且有 `store.withdraw`:顯示「從小金庫領零用金」。 */
  @Field(() => Boolean)
  canTakeFloat!: boolean;

  /**
   * 「從小金庫領零用金」的初值 = 這家店的開班預設零用金(刮刮樂設定;沒有 `canTakeFloat` = 0)。
   * 超過小金庫應有照樣帶入,[開班] 時照出庫規則擋下(客戶回饋 2026-12 F1)。
   */
  @Field(() => Int)
  defaultFloat!: number;

  /** 系統依時間找到的排班(`findEntryForShift`);找不到 = null。 */
  @Field(() => ID, { nullable: true })
  suggestedEntryId!: string | null;

  /** 這個人今天在這家店的排班(可以改選)。 */
  @Field(() => [LotteryStoreEntryOptionModel])
  entries!: LotteryStoreEntryOptionModel[];

  /** 這家店的排班規則「打卡需上傳照片」開著:[打卡] 要先選照片(客戶回饋 2026-12 W3)。 */
  @Field(() => Boolean)
  punchPhotoRequired!: boolean;
}

@ObjectType()
export class LotteryStoreOpenShiftFormPayload {
  @Field(() => LotteryStoreOpenShiftFormModel)
  item!: LotteryStoreOpenShiftFormModel;
}

@ObjectType()
export class LotteryStoreShiftPayload {
  @Field(() => LotteryStoreShiftModel)
  item!: LotteryStoreShiftModel;

  /**
   * 這次寫的現金流水(投庫、出庫、開班領零用金):58mm 投庫單 / 出庫單的 QR 連到即時現金帳那一筆;
   * 沒寫流水(開班沒領零用金、其他動作)= null
   */
  @Field(() => ID, { nullable: true })
  movementId?: string | null;

  /** 這個收銀點的印表機(投庫單 / 出庫單列印的預設;null = 分店預設) */
  @Field(() => ID, { nullable: true })
  cashPointPrinterId?: string | null;
}

/** 開班視窗 [打卡] 的結果。 */
@ObjectType()
export class LotteryStorePunchPayload {
  @Field(() => ID, { nullable: true })
  entryId!: string | null;

  @Field(() => GraphQLISODateTime)
  at!: Date;
}

/** 班次資訊(規格 6.6、14.9;ST-42a)。 */
@ObjectType("LotteryShiftInfo")
export class LotteryShiftInfoModel {
  @Field(() => ID)
  id!: string;

  @Field(() => LotteryAccountsRefModel)
  cashPoint!: LotteryAccountsRefModel;

  @Field(() => LotteryAccountsRefModel)
  openedBy!: LotteryAccountsRefModel;

  @Field(() => GraphQLISODateTime)
  openedAt!: Date;

  @Field(() => Int)
  openingFloat!: number;

  /** `vault` 從小金庫領 / `none` 第一班沒領 / `handover` 上一班留給下一班。 */
  @Field(() => String)
  openingFloatSource!: string;

  /** 對應的排班;臨時代班 = null。 */
  @Field(() => LotteryStoreEntryOptionModel, { nullable: true })
  entry!: LotteryStoreEntryOptionModel | null;

  /** 任務快照(開班 / 改對應排班時寫入)。 */
  @Field(() => LotteryStoreEntryTaskModel, { nullable: true })
  taskSnapshot!: LotteryStoreEntryTaskModel | null;

  /** 開班時記下的崗位不一致。 */
  @Field(() => Boolean)
  positionMismatch!: boolean;

  /** 已送出交班結帳(對應排班固定)。 */
  @Field(() => Boolean)
  closed!: boolean;

  /** 操作者可以改對應排班(負責人或店長、還沒交班)。 */
  @Field(() => Boolean)
  canReassign!: boolean;

  /** 改對應排班可以選的排班(負責人開班那天在這家店的排班);不能改時為空。 */
  @Field(() => [LotteryStoreEntryOptionModel])
  entryOptions!: LotteryStoreEntryOptionModel[];
}

@ObjectType()
export class LotteryShiftInfoPayload {
  @Field(() => LotteryShiftInfoModel)
  item!: LotteryShiftInfoModel;
}

/**
 * 58mm 單據 QR code 連到的頁面路由(依模組樹,不依讀者權限;`ReceiptLinksService`)。
 * 模組或祖先停用、沒有 route → null。
 */
@ObjectType("LotteryReceiptLinks")
export class LotteryReceiptLinksModel {
  /** 即時現金帳(帳戶管理;投庫單、出庫單、存款單接 `?tab=cash&movementId=`) */
  @Field(() => String, { nullable: true })
  cashLedger!: string | null;

  /** 店面管理檢視頁(交班結帳單、日結單、退貨退款收據接 `/<提交 id>`) */
  @Field(() => String, { nullable: true })
  storeView!: string | null;

  /** 進貨單檢視頁(進貨點收單接 `/<提交 id>`) */
  @Field(() => String, { nullable: true })
  purchaseView!: string | null;

  /** 調貨單檢視頁(調貨出貨單、調貨點收單、調貨付款收據接 `/<提交 id>`) */
  @Field(() => String, { nullable: true })
  transferView!: string | null;

  /** 批售單檢視頁(批售出貨單、批售收款收據接 `/<提交 id>`) */
  @Field(() => String, { nullable: true })
  wholesaleView!: string | null;
}
