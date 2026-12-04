import { Field, GraphQLISODateTime, ID, InputType } from "@nestjs/graphql";

/** 客戶代墊款帳戶清單(範圍 = 可見範圍內分店的帳戶)。篩選缺席 / null = 不篩。 */
@InputType()
export class LotteryCustomerAdvanceAccountsInput {
  /** 只看某一家分店。 */
  @Field(() => ID, { nullable: true })
  orgId?: string | null;

  /** `active` / `inactive`。 */
  @Field(() => String, { nullable: true })
  status?: string | null;
}

/** 新增帳戶(`accounts.edit-customer-advance-account`):分店建立後不能改。 */
@InputType()
export class CreateLotteryCustomerAdvanceAccountInput {
  @Field(() => ID)
  orgId!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  phone?: string | null;

  @Field(() => String, { nullable: true })
  note?: string | null;
}

/** 編輯帳戶:缺席 = 不改。 */
@InputType()
export class UpdateLotteryCustomerAdvanceAccountInput {
  @Field(() => ID)
  id!: string;

  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => String, { nullable: true })
  phone?: string | null;

  @Field(() => String, { nullable: true })
  status?: string | null;

  @Field(() => String, { nullable: true })
  note?: string | null;
}

/** 帳戶詳情的交易(期間以發生時間篩;缺席 = 不篩)。 */
@InputType()
export class LotteryCustomerAdvanceTransactionsInput {
  @Field(() => ID)
  accountId!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  from?: Date | null;

  /** 不含。 */
  @Field(() => GraphQLISODateTime, { nullable: true })
  to?: Date | null;

  @Field(() => String, { nullable: true })
  type?: string | null;
}

/** 沖正(`accounts.reverse-customer-advance`):原因必填。 */
@InputType()
export class ReverseLotteryCustomerAdvanceInput {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  reason!: string;
}
