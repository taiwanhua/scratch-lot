import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { LotteryAccountsRefModel } from "./lottery-bank-account.model";

@ObjectType("LotteryUnredeemedPrizeAbilities")
export class LotteryUnredeemedPrizeAbilitiesModel {
  /** `accounts.record-unredeemed-prize` 且未領獎。 */
  @Field(() => Boolean)
  canClaim!: boolean;

  /** `accounts.reverse-unredeemed-prize` 且未領獎(已領獎要先沖正那筆兌獎入帳)。 */
  @Field(() => Boolean)
  canReverse!: boolean;
}

/** 銀行帳戶參照:帳戶名稱(戶名 + 末 5 碼)。 */
@ObjectType("LotteryUnredeemedPrizeAccount")
export class LotteryUnredeemedPrizeAccountModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  label!: string;
}

/**
 * 銀未兌(客戶回饋 2026-12 B5–B9;欄位語意正本 `docs/modules/project/accounts.md`「銀未兌」)。
 * 稅額與給客戶金額是實際的;`system*` 是系統算的(使用者改過時兩個不同)。
 */
@ObjectType("LotteryUnredeemedPrize")
export class LotteryUnredeemedPrizeModel {
  @Field(() => ID)
  id!: string;

  @Field(() => LotteryAccountsRefModel)
  org!: LotteryAccountsRefModel;

  @Field(() => GraphQLISODateTime)
  occurredAt!: Date;

  @Field(() => Int)
  prizeAmount!: number;

  @Field(() => Int)
  incomeTax!: number;

  @Field(() => Int)
  stampTax!: number;

  @Field(() => Int)
  payoutAmount!: number;

  @Field(() => Int)
  systemIncomeTax!: number;

  @Field(() => Int)
  systemStampTax!: number;

  @Field(() => Int)
  systemPayoutAmount!: number;

  /** 顯示用張編號;沒填 = null。 */
  @Field(() => String, { nullable: true })
  ticketLabel!: string | null;

  /** 這張是登記分店持有的(false = 外店的張,列表標「外店」);沒填編號 = null */
  @Field(() => Boolean, { nullable: true })
  isOwnStore!: boolean | null;

  /** 扣款帳戶;沒選 = null(現金另外運來)。帳戶看不到時名稱是空字串。 */
  @Field(() => LotteryUnredeemedPrizeAccountModel, { nullable: true })
  debitAccount!: LotteryUnredeemedPrizeAccountModel | null;

  /** 扣款金額(銀行支出「銀未兌」記的金額;≤ 給客戶金額);沒選扣款帳戶 = null */
  @Field(() => Int, { nullable: true })
  debitAmount!: number | null;

  @Field(() => ID, { nullable: true })
  debitTransactionId!: string | null;

  /** `unclaimed` / `claimed` / `reversed`。 */
  @Field(() => String)
  status!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  claimedAt!: Date | null;

  @Field(() => Int, { nullable: true })
  claimAmount!: number | null;

  @Field(() => LotteryUnredeemedPrizeAccountModel, { nullable: true })
  claimAccount!: LotteryUnredeemedPrizeAccountModel | null;

  @Field(() => ID, { nullable: true })
  claimTransactionId!: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  reversedAt!: Date | null;

  @Field(() => String, { nullable: true })
  reverseReason!: string | null;

  @Field(() => String, { nullable: true })
  note!: string | null;

  @Field(() => LotteryAccountsRefModel, { nullable: true })
  createdBy!: LotteryAccountsRefModel | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => LotteryUnredeemedPrizeAbilitiesModel)
  abilities!: LotteryUnredeemedPrizeAbilitiesModel;
}

@ObjectType()
export class LotteryUnredeemedPrizesPayload {
  @Field(() => [LotteryUnredeemedPrizeModel])
  items!: LotteryUnredeemedPrizeModel[];

  @Field(() => Int)
  totalCount!: number;

  /** 列表範圍內未領獎的筆數與給客戶金額合計(店還沒拿回來的錢)。 */
  @Field(() => Int)
  unclaimedCount!: number;

  @Field(() => Int)
  unclaimedPayout!: number;
}

/** 單筆(詳情彈窗):照片的短效讀取網址另給。 */
@ObjectType()
export class LotteryUnredeemedPrizePayload {
  @Field(() => LotteryUnredeemedPrizeModel)
  item!: LotteryUnredeemedPrizeModel;

  /** 中獎刮刮樂照片的短效讀取網址(私有;讀得到這筆才簽)。 */
  @Field(() => String, { nullable: true })
  photoUrl!: string | null;
}
