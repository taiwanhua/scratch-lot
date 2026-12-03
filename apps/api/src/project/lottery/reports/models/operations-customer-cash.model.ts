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
