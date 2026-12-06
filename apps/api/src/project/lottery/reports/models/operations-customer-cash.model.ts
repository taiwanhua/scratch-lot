import { Field, Int, ObjectType } from "@nestjs/graphql";

/** 客戶代墊款區塊的一種交易(期間內;沖正抵掉原交易)。 */
@ObjectType("LotteryOperationsCustomerAdvanceType")
export class LotteryOperationsCustomerAdvanceTypeModel {
  /** `advance` / `collect` / `payable` / `payout`。 */
  @Field(() => String)
  type!: string;

  /** 筆數(不含沖正)。 */
  @Field(() => Int)
  count!: number;

  /** 金額(原交易 − 沖正)。 */
  @Field(() => Int)
  amount!: number;

  @Field(() => Int)
  reversalCount!: number;
}

/** 營運報表「客戶代墊款」區塊(專案規格 11.2、10.5)。 */
@ObjectType("LotteryOperationsCustomerAdvances")
export class LotteryOperationsCustomerAdvancesModel {
  @Field(() => [LotteryOperationsCustomerAdvanceTypeModel])
  types!: LotteryOperationsCustomerAdvanceTypeModel[];

  /** 期末:客戶欠店(正餘額的帳戶加總)。 */
  @Field(() => Int)
  customerOwes!: number;

  /** 期末:店欠客戶(負餘額的帳戶加總,正數)。 */
  @Field(() => Int)
  storeOwes!: number;
}

/**
 * 營運報表「交班申報」區塊(客戶回饋 2026-12;X7):期間內第一次送出、期末那一刻有效的那一次交班結帳的第 ③ 步申報
 * 合計(和區塊 5a 交班差額同一個口徑;退回後再送出看期末那一刻有效的那一次)。日結、舊資料沒有申報,不算。
 */
@ObjectType("LotteryOperationsShiftDeclared")
export class LotteryOperationsShiftDeclaredModel {
  /** 有申報的交班結帳張數。 */
  @Field(() => Int)
  checkoutCount!: number;

  @Field(() => Int)
  computerSales!: number;

  @Field(() => Int)
  computerRedemptions!: number;

  /** 這一班贈送總金額的合計(2026-12-06;應有扣掉;加欄位前的資料 = 0)。 */
  @Field(() => Int)
  giftTotal!: number;

  /** 運動彩券現金結餘(可負數)。 */
  @Field(() => Int)
  sportsBalance!: number;

  /** 代墊(客戶欠店;應有扣掉)。 */
  @Field(() => Int)
  advanceCount!: number;

  @Field(() => Int)
  advanceAmount!: number;

  /** 應付客戶(店欠客戶;應有加回)。 */
  @Field(() => Int)
  payableCount!: number;

  @Field(() => Int)
  payableAmount!: number;
}
