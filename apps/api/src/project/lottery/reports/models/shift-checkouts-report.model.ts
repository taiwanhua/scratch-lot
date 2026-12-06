import {
  Field,
  Float,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

/** 原班之後的一筆更正(不改原班的結帳快照,另外列出)。 */
@ObjectType("LotteryShiftPostCloseEntry")
export class LotteryShiftPostCloseEntryModel {
  /** `redemption` 兌獎 / `stocktake` 盤點補登 / `refund` 退貨退款 / `cashCorrection` 現金更正 / `other` */
  @Field(() => String)
  category!: string;

  /** 對那一班抽屜的影響(帶正負號) */
  @Field(() => Float)
  amount!: number;

  /** 記錄時間(更正發生當時) */
  @Field(() => GraphQLISODateTime)
  recordedAt!: Date;

  /** 記在那一班所在月份關帳之後(營運報表歸「前期更正」) */
  @Field(() => Boolean)
  priorPeriod!: boolean;
}

/** 班次結帳歷史的一列(規格 11.3、14.9;Figma RE-05)。 */
@ObjectType("LotteryShiftCheckoutRow")
export class LotteryShiftCheckoutRowModel {
  @Field(() => ID)
  checkoutId!: string;

  @Field(() => ID)
  orgId!: string;

  @Field(() => ID)
  cashPointId!: string;

  @Field(() => String)
  cashPointName!: string;

  @Field(() => GraphQLISODateTime)
  openedAt!: Date;

  /** 結帳時間(送出交班結帳) */
  @Field(() => GraphQLISODateTime)
  submittedAt!: Date;

  /** 負責人(開班的人) */
  @Field(() => String)
  leader!: string;

  /** 協同(同一筆人力需求裡協同任務填的人;從排班取得) */
  @Field(() => [String])
  helpers!: string[];

  /** 任務快照的職責:`leader` 負責 / `helper` 協同;未對應排班或對不到 = null */
  @Field(() => String, { nullable: true })
  taskRole!: string | null;

  /** 任務快照的崗位名稱(欄位管理「崗位」;找不到選項顯示代碼) */
  @Field(() => String, { nullable: true })
  taskPosition!: string | null;

  /** 任務內容(欄位管理「執行任務」的名稱) */
  @Field(() => String, { nullable: true })
  taskName!: string | null;

  /**
   * 兌獎(結帳快照;客戶回饋 2026-12 X2):張數店 = 交班時輸入的兌獎合計(已刷條碼登記 + 未逐張登記);
   * 編號店 = 已刷條碼登記的兌獎合計。正數。
   */
  @Field(() => Float)
  redemptions!: number;

  /**
   * 交班第 ③ 步申報(客戶回饋 2026-12 X7;舊資料 = null):電腦型淨額 = 總銷售 − 總兌獎、運動彩券現金結餘(可負)、
   * 客戶代墊款淨額 = − 代墊 + 應付客戶(對抽屜的影響)。三個都已含在應有裡。
   */
  @Field(() => Float, { nullable: true })
  computerNet!: number | null;

  /** 這一班贈送總金額(2026-12-06;應有已扣掉;有申報但加欄位前送出的 = 0)。 */
  @Field(() => Float, { nullable: true })
  giftTotal!: number | null;

  @Field(() => Float, { nullable: true })
  sportsBalance!: number | null;

  @Field(() => Float, { nullable: true })
  advanceNet!: number | null;

  @Field(() => Float)
  expected!: number;

  @Field(() => Float)
  counted!: number;

  @Field(() => Float)
  difference!: number;

  /** 差額原因(名稱快照;有說明時接在後面) */
  @Field(() => String, { nullable: true })
  diffReason!: string | null;

  /** 事後更正合計(不加進應有 / 差額;差額照結帳快照) */
  @Field(() => Float)
  postClose!: number;

  /** 事後更正逐筆(依記錄時間) */
  @Field(() => [LotteryShiftPostCloseEntryModel])
  postCloseEntries!: LotteryShiftPostCloseEntryModel[];

  /** 盤點:`skip` 跳過 / `reuse` 沿用 / `new` 現在盤點 */
  @Field(() => String)
  stocktakeMode!: string;

  /** 跳過盤點的原因 */
  @Field(() => String, { nullable: true })
  skipReason!: string | null;

  /** 盤點單沒盤的本數(0 = 盤完) */
  @Field(() => Int)
  uncountedBooks!: number;

  /** 審核:`pending` 待審核 / `confirmed` 已核准 / `returned` 已退回 */
  @Field(() => String)
  status!: string;
}

/** 班次結帳歷史報表(規格 11.3;分店最多 20 家)。 */
@ObjectType("LotteryShiftCheckoutsReport")
export class LotteryShiftCheckoutsReportModel {
  @Field(() => [LotteryShiftCheckoutRowModel])
  rows!: LotteryShiftCheckoutRowModel[];
}

/** 條件的收銀點下拉:選的分店的收銀點(含停用的,歷史紀錄要找得到)。 */
@ObjectType("LotteryReportCashPoint")
export class LotteryReportCashPointModel {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  orgId!: string;

  @Field(() => String)
  name!: string;
}
