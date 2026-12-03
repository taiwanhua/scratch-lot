import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { LotteryAccountsRefModel } from "./lottery-bank-account.model";

@ObjectType("LotteryCustomerAdvanceAccountAbilities")
export class LotteryCustomerAdvanceAccountAbilitiesModel {
  /** `accounts.edit-customer-advance-account`(帳戶的分店在可見範圍內)。 */
  @Field(() => Boolean)
  canEdit!: boolean;

  /** 同 `canEdit`,且沒有任何交易。 */
  @Field(() => Boolean)
  canDelete!: boolean;

  /** `accounts.reverse-customer-advance`。 */
  @Field(() => Boolean)
  canReverse!: boolean;
}

/** 最近一筆交易(清單的「最近一筆」欄)。 */
@ObjectType("LotteryCustomerAdvanceLatest")
export class LotteryCustomerAdvanceLatestModel {
  @Field(() => GraphQLISODateTime)
  occurredAt!: Date;

  /** `advance` / `collect` / `payable` / `payout`。 */
  @Field(() => String)
  type!: string;

  @Field(() => Int)
  amount!: number;

  @Field(() => Boolean)
  isReversal!: boolean;
}

/**
 * 客戶代墊款帳戶(專案規格 10.5;欄位語意正本 `docs/modules/project/accounts.md`「客戶代墊款」)。
 * `balance` 不存,依交易即時算(代墊 + 支付 − 收回 − 應付):正數 = 客戶欠店、負數 = 店欠客戶。
 */
@ObjectType("LotteryCustomerAdvanceAccount")
export class LotteryCustomerAdvanceAccountModel {
  @Field(() => ID)
  id!: string;

  /** 分店(帳戶歸屬)。 */
  @Field(() => LotteryAccountsRefModel)
  org!: LotteryAccountsRefModel;

  /** 客戶名稱 = 帳戶名。 */
  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  phone!: string | null;

  /** `active` / `inactive`。 */
  @Field(() => String)
  status!: string;

  @Field(() => String, { nullable: true })
  note!: string | null;

  @Field(() => Int)
  balance!: number;

  @Field(() => Boolean)
  hasTransactions!: boolean;

  @Field(() => LotteryCustomerAdvanceLatestModel, { nullable: true })
  latest!: LotteryCustomerAdvanceLatestModel | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => LotteryCustomerAdvanceAccountAbilitiesModel)
  abilities!: LotteryCustomerAdvanceAccountAbilitiesModel;
}

@ObjectType()
export class LotteryCustomerAdvanceAccountPayload {
  @Field(() => LotteryCustomerAdvanceAccountModel)
  item!: LotteryCustomerAdvanceAccountModel;
}

@ObjectType()
export class LotteryCustomerAdvanceAccountsPayload {
  @Field(() => [LotteryCustomerAdvanceAccountModel])
  items!: LotteryCustomerAdvanceAccountModel[];
}

@ObjectType()
export class DeleteLotteryCustomerAdvanceAccountPayload {
  @Field(() => ID)
  id!: string;
}

/** 交班結帳、看板的帳戶選單一列(使用中的帳戶 + 目前餘額)。 */
@ObjectType("LotteryCustomerAdvanceAccountOption")
export class LotteryCustomerAdvanceAccountOptionModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => Int)
  balance!: number;
}

/**
 * 客戶代墊款交易(只新增;沖正的那一筆 `reversalOfId` 指向原交易)。
 * `increase` / `decrease` 是對餘額的影響(正 = 客戶欠店方向);`balanceAfter` = 這一筆之後的餘額。
 */
@ObjectType("LotteryCustomerAdvanceTransaction")
export class LotteryCustomerAdvanceTransactionModel {
  @Field(() => ID)
  id!: string;

  @Field(() => GraphQLISODateTime)
  occurredAt!: Date;

  /** `advance` / `collect` / `payable` / `payout`。 */
  @Field(() => String)
  type!: string;

  /** `checkout` / `board`。 */
  @Field(() => String)
  source!: string;

  @Field(() => Int)
  amount!: number;

  /** 對餘額的影響(帶正負號)。 */
  @Field(() => Int)
  effect!: number;

  @Field(() => Int)
  balanceAfter!: number;

  /** 收銀點名稱(沒有 = null)。 */
  @Field(() => String, { nullable: true })
  cashPointName!: string | null;

  @Field(() => ID, { nullable: true })
  checkoutId!: string | null;

  @Field(() => ID, { nullable: true })
  reversalOfId!: string | null;

  /** 已被沖正。 */
  @Field(() => Boolean)
  reversed!: boolean;

  /** 沖正記在那一班交班之後(事後更正,C3)。 */
  @Field(() => Boolean)
  isPostClose!: boolean;

  @Field(() => String, { nullable: true })
  note!: string | null;

  @Field(() => String)
  createdByName!: string;

  /** `accounts.reverse-customer-advance`、還沒被沖正、本身不是沖正。 */
  @Field(() => Boolean)
  canReverse!: boolean;
}

@ObjectType()
export class LotteryCustomerAdvanceTransactionsPayload {
  @Field(() => [LotteryCustomerAdvanceTransactionModel])
  items!: LotteryCustomerAdvanceTransactionModel[];

  /** 期間內增加(代墊、支付)。 */
  @Field(() => Int)
  increase!: number;

  /** 期間內減少(收回、應付;正數)。 */
  @Field(() => Int)
  decrease!: number;
}

@ObjectType()
export class LotteryCustomerAdvanceTransactionPayload {
  @Field(() => LotteryCustomerAdvanceTransactionModel)
  item!: LotteryCustomerAdvanceTransactionModel;
}
