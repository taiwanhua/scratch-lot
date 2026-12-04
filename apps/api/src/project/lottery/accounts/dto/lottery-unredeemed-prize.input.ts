import { Field, GraphQLISODateTime, ID, InputType, Int } from "@nestjs/graphql";

/** 銀未兌列表(範圍 = 可見範圍內分店的)。篩選缺席 / null = 不篩;期間以日期篩(`to` 不含)。 */
@InputType()
export class LotteryUnredeemedPrizesInput {
  @Field(() => ID, { nullable: true })
  orgId?: string | null;

  /** `unclaimed` / `claimed` / `reversed`。 */
  @Field(() => String, { nullable: true })
  status?: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  from?: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  to?: Date | null;
}

/**
 * [+ 登記銀未兌](`accounts.record-unredeemed-prize`)。稅額與給客戶金額缺席 = 用系統算的(B5);
 * 刮刮樂編號、扣款帳戶、備註選填。
 */
@InputType()
export class RecordLotteryUnredeemedPrizeInput {
  @Field(() => ID)
  orgId!: string;

  /** 日期(租戶時區當天 00:00);不能是已關帳的月份。 */
  @Field(() => GraphQLISODateTime)
  occurredAt!: Date;

  /** 上傳用途 `UNREDEEMED_PRIZE_PHOTO` 簽出的路徑。 */
  @Field(() => String)
  photoPath!: string;

  @Field(() => Int)
  prizeAmount!: number;

  @Field(() => Int, { nullable: true })
  incomeTax?: number | null;

  @Field(() => Int, { nullable: true })
  stampTax?: number | null;

  @Field(() => Int, { nullable: true })
  payoutAmount?: number | null;

  /** 刮刮樂編號(刷條碼或手輸;選填)。 */
  @Field(() => String, { nullable: true })
  ticketCode?: string | null;

  /** 從銀行帳戶扣款(選填;選了 = 同一個交易記一筆銀行支出「銀未兌」)。 */
  @Field(() => ID, { nullable: true })
  debitAccountId?: string | null;

  /**
   * 扣款金額(選了扣款帳戶才有;缺席 = 給客戶金額)。可以比給客戶金額小:0 < 扣款金額 ≤ 給客戶金額,
   * 剩下的是店外帶來的現金、不記帳。沒選扣款帳戶卻給了 → 欄位錯誤 `debitAmount`。
   */
  @Field(() => Int, { nullable: true })
  debitAmount?: number | null;

  @Field(() => String, { nullable: true })
  note?: string | null;
}

/** [已領獎](`accounts.record-unredeemed-prize`):記一筆銀行「兌獎入帳」。 */
@InputType()
export class ClaimLotteryUnredeemedPrizeInput {
  @Field(() => ID)
  id!: string;

  /** 領獎日期;不能是已關帳的月份。 */
  @Field(() => GraphQLISODateTime)
  claimedAt!: Date;

  /** 入帳金額(預設 = 中獎金額 − 稅額)。 */
  @Field(() => Int)
  amount!: number;

  @Field(() => ID)
  accountId!: string;
}

/** 沖正(`accounts.reverse-unredeemed-prize`;只限未領獎):原因必填。 */
@InputType()
export class ReverseLotteryUnredeemedPrizeInput {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  reason!: string;
}
