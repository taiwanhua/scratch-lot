import { Injectable } from "@nestjs/common";
import type { Types } from "mongoose";

import {
  BANK_TRANSACTION_TYPE,
  UNREDEEMED_PRIZE_REF_TYPE,
} from "@repo/domain/project/lottery-accounts";

import type { OperatorContext } from "../../../database/operator-context";
import {
  LotteryBankTransactionsRepository,
  LotteryUnredeemedPrizesRepository,
} from "../../database/lottery-accounts/lottery-accounts.repositories";

/** 筆數與金額。 */
export interface UnredeemedPrizeTally {
  count: number;
  amount: number;
}

/** 一家店一段期間的銀未兌(營運報表區塊)。 */
export interface UnredeemedPrizePeriodStats {
  /** 期間內登記的(依日期;含之後沖正的):筆數與給客戶金額 */
  registered: UnredeemedPrizeTally;
  /** 期間內沖正的:筆數與給客戶金額 */
  reversed: UnredeemedPrizeTally;
  /** 期間內領獎入帳(原入帳 − 期間內沖正的入帳):筆數與入帳金額 */
  claimed: UnredeemedPrizeTally;
  /** 期末那一刻還沒領獎的:筆數與給客戶金額(店付出去、還沒從銀行領回來的錢) */
  unclaimedAtEnd: UnredeemedPrizeTally;
}

interface PrizeRow {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  occurredAt: Date;
  payoutAmount: number;
  reversedAt: Date | null;
}

interface IncomeRow {
  _id: Types.ObjectId;
  refId: Types.ObjectId | null;
  amount: number;
  occurredAt: Date;
  reversalOf: Types.ObjectId | null;
}

const empty = (): UnredeemedPrizeTally => ({ count: 0, amount: 0 });

/**
 * 銀未兌在某個時點的狀態(客戶回饋 2026-12 B9;正本 `docs/modules/project/accounts.md`「銀未兌」):
 * 營運報表「銀未兌」區塊與關帳快照的期末未領總額共用。**不看目前的 `status`**,由時間重算(重跑舊報表數字不變):
 *
 * - 那一刻已登記 = 日期 < 時點;已沖正 = 沖正時間 < 時點
 * - 那一刻已領獎 = 有掛這筆的「兌獎入帳」發生時間 < 時點,而且沖正它的那一筆(如果有)不早於時點
 *
 * 讀取用呼叫端的讀者(報表 / 關帳都是租戶邊界);銀行交易一次讀完,與筆數無關。
 */
@Injectable()
export class UnredeemedPrizeBalances {
  constructor(
    private readonly prizes: LotteryUnredeemedPrizesRepository,
    private readonly transactions: LotteryBankTransactionsRepository,
  ) {}

  /** 時點(不含)那一刻還沒領獎的,依分店:筆數與給客戶金額。 */
  async unclaimedAt(
    reader: OperatorContext,
    asOf: Date,
    orgIds?: readonly Types.ObjectId[],
  ): Promise<Map<string, UnredeemedPrizeTally>> {
    const rows = await this.rowsBefore(reader, asOf, orgIds);
    const claimed = await this.claimedAt(reader, rows, asOf);
    const result = new Map<string, UnredeemedPrizeTally>();
    for (const row of rows) {
      if (
        (row.reversedAt !== null && row.reversedAt < asOf) ||
        claimed.has(String(row._id))
      ) {
        continue;
      }
      const key = String(row.orgId);
      const tally = result.get(key) ?? empty();
      tally.count += 1;
      tally.amount += row.payoutAmount;
      result.set(key, tally);
    }
    return result;
  }

  /** 一家店在 `[from, to)` 的銀未兌(營運報表區塊)。 */
  async periodOf(
    reader: OperatorContext,
    orgId: Types.ObjectId,
    from: Date,
    to: Date,
  ): Promise<UnredeemedPrizePeriodStats> {
    const rows = await this.rowsBefore(reader, to, [orgId]);
    const registered = empty();
    const reversed = empty();
    for (const row of rows) {
      if (row.occurredAt >= from) {
        registered.count += 1;
        registered.amount += row.payoutAmount;
      }
      if (
        row.reversedAt !== null &&
        row.reversedAt >= from &&
        row.reversedAt < to
      ) {
        reversed.count += 1;
        reversed.amount += row.payoutAmount;
      }
    }
    const incomes = await this.incomesOf(reader, rows, to);
    const claimed = empty();
    for (const income of incomes) {
      if (income.occurredAt < from) {
        continue;
      }
      if (income.reversalOf === null) {
        claimed.count += 1;
        claimed.amount += income.amount;
      } else {
        claimed.count -= 1;
        claimed.amount -= income.amount;
      }
    }
    const unclaimed = await this.unclaimedAt(reader, to, [orgId]);
    return {
      registered,
      reversed,
      claimed,
      unclaimedAtEnd: unclaimed.get(String(orgId)) ?? empty(),
    };
  }

  private rowsBefore(
    reader: OperatorContext,
    asOf: Date,
    orgIds?: readonly Types.ObjectId[],
  ): Promise<PrizeRow[]> {
    return this.prizes.findMany(
      reader,
      {
        occurredAt: { $lt: asOf },
        ...(orgIds === undefined ? {} : { orgId: { $in: [...orgIds] } }),
      },
      { select: "orgId occurredAt payoutAmount reversedAt" },
    );
  }

  /** 掛這些銀未兌、時點前的「兌獎入帳」(含沖正的那一筆)。 */
  private async incomesOf(
    reader: OperatorContext,
    rows: readonly PrizeRow[],
    asOf: Date,
  ): Promise<IncomeRow[]> {
    if (rows.length === 0) {
      return [];
    }
    return this.transactions.findMany(
      reader,
      {
        refType: UNREDEEMED_PRIZE_REF_TYPE,
        refId: { $in: rows.map((row) => row._id) },
        type: BANK_TRANSACTION_TYPE.redemptionIncome,
        occurredAt: { $lt: asOf },
      },
      { select: "refId amount occurredAt reversalOf" },
    );
  }

  /** 時點那一刻已領獎的銀未兌 id。 */
  private async claimedAt(
    reader: OperatorContext,
    rows: readonly PrizeRow[],
    asOf: Date,
  ): Promise<Set<string>> {
    const incomes = await this.incomesOf(reader, rows, asOf);
    const cancelled = new Set(
      incomes.flatMap((income) =>
        income.reversalOf === null ? [] : [String(income.reversalOf)],
      ),
    );
    return new Set(
      incomes.flatMap((income) =>
        income.reversalOf === null &&
        income.refId !== null &&
        !cancelled.has(String(income._id))
          ? [String(income.refId)]
          : [],
      ),
    );
  }
}
