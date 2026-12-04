import { Field, Int, ObjectType } from "@nestjs/graphql";

/** 筆數與金額。 */
@ObjectType("LotteryOperationsTally")
export class LotteryOperationsTallyModel {
  @Field(() => Int)
  count!: number;

  @Field(() => Int)
  amount!: number;
}

/**
 * 營運報表「銀未兌」區塊(客戶回饋 2026-12 B9;正本 `docs/modules/project/reports.md`):由時間重算,
 * 不看目前狀態(重跑舊報表數字不變)。
 */
@ObjectType("LotteryOperationsUnredeemedPrizes")
export class LotteryOperationsUnredeemedPrizesModel {
  /** 期間內登記的(依日期;含之後沖正的):給客戶金額 */
  @Field(() => LotteryOperationsTallyModel)
  registered!: LotteryOperationsTallyModel;

  /** 期間內沖正的:給客戶金額 */
  @Field(() => LotteryOperationsTallyModel)
  reversed!: LotteryOperationsTallyModel;

  /** 期間內領獎入帳(原入帳 − 期間內沖正的入帳):入帳金額 */
  @Field(() => LotteryOperationsTallyModel)
  claimed!: LotteryOperationsTallyModel;

  /** 期末還沒領獎的:給客戶金額 */
  @Field(() => LotteryOperationsTallyModel)
  unclaimedAtEnd!: LotteryOperationsTallyModel;
}
