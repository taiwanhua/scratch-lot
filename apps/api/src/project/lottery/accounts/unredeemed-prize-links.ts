import { Injectable } from "@nestjs/common";
import type { Types } from "mongoose";

import {
  BANK_TRANSACTION_TYPE,
  UNREDEEMED_PRIZE_REF_TYPE,
  UNREDEEMED_PRIZE_STATUS,
} from "@repo/domain/project/lottery-accounts";

import { AuditService } from "../../../audit/audit.service";
import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import {
  type LotteryUnredeemedPrizeDocument,
  LotteryUnredeemedPrizesRepository,
} from "../../database/lottery-accounts/lottery-accounts.repositories";
import { TicketLocks } from "../redemption/ticket-locks";
import { ACCOUNTS_AUDIT } from "./accounts-audit";
import { ACCOUNTS_REASONS, validationError } from "./accounts-error";

export type UnredeemedPrizeRecord = Persisted<LotteryUnredeemedPrizeDocument>;

/** 銀行交易被沖正時要看的欄位。 */
interface ReversedBankTransaction {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId | null;
  type: string;
  refType: string | null;
  refId: Types.ObjectId | null;
}

/**
 * 銀未兌的狀態改變(客戶回饋 2026-12 B5;正本 `docs/modules/project/accounts.md`「銀未兌」),
 * 銀未兌本身與銀行沖正共用:
 *
 * - `markReversed`:未領獎 → 已沖正 + 釋放票號鎖(條件更新;兩人同時按只有一個成功)
 * - `onBankReversal`:`BankTransactionsService.reverseRecord` 沖正一筆掛銀未兌的交易時(同一個交易)
 *   - 沖正「兌獎入帳」→ 已領獎回到**未領獎**(清掉領獎欄位)
 *   - 沖正扣款的「銀未兌」→ 銀未兌一起沖正;已領獎 → 擋下 `UNREDEEMED_PRIZE_CLAIMED`(要先沖正入帳);
 *     已經沖正(由銀未兌的 [沖正] 帶動)= 不做事
 *
 * 讀寫以租戶邊界(沖正銀行交易的人不一定看得到那家分店的銀未兌)。
 */
@Injectable()
export class UnredeemedPrizeLinks {
  constructor(
    private readonly prizes: LotteryUnredeemedPrizesRepository,
    private readonly locks: TicketLocks,
    private readonly orgs: OrgsRepository,
    private readonly audit: AuditService,
  ) {}

  /** 交易內:未領獎 → 已沖正,釋放票號鎖;不是未領獎 → `VALIDATION_FAILED`。 */
  async markReversed(
    operator: OperatorContext,
    row: UnredeemedPrizeRecord,
    reason: string,
  ): Promise<UnredeemedPrizeRecord> {
    const writer = await this.writerOf(operator, row.tenantId);
    const next = await this.prizes.findOneAndUpdate(
      writer,
      {
        _id: row._id,
        status: UNREDEEMED_PRIZE_STATUS.unclaimed,
        version: row.version,
      },
      {
        $set: {
          status: UNREDEEMED_PRIZE_STATUS.reversed,
          reversedAt: new Date(),
          reversedBy: operator.actorId,
          reverseReason: reason,
        },
        $inc: { version: 1 },
      },
    );
    if (next === null) {
      throw notUnclaimed(await this.prizes.findById(writer, row._id));
    }
    await this.locks.release(operator, row.tenantId, row._id);
    await this.audit.record(operator, {
      action: ACCOUNTS_AUDIT.unredeemedPrizeReverse,
      targetType: ACCOUNTS_AUDIT.unredeemedPrizeTarget,
      targetId: row._id,
      before: { status: row.status },
      after: { status: next.status, reason },
    });
    return next;
  }

  /** 銀行交易被沖正(交易內,`reverseRecord` 呼叫):同步銀未兌的狀態。不是掛銀未兌的 → 不做事。 */
  async onBankReversal(
    operator: OperatorContext,
    original: ReversedBankTransaction,
    reason: string,
  ): Promise<void> {
    if (
      original.refType !== UNREDEEMED_PRIZE_REF_TYPE ||
      original.refId === null
    ) {
      return;
    }
    const writer = await this.writerOf(operator, original.tenantId);
    const row = await this.prizes.findById(writer, original.refId);
    if (row === null) {
      return;
    }
    if (
      original.type === BANK_TRANSACTION_TYPE.redemptionIncome &&
      row.claimTransactionId?.equals(original._id) === true
    ) {
      await this.unclaim(operator, writer, row);
      return;
    }
    if (
      original.type === BANK_TRANSACTION_TYPE.unredeemedPrize &&
      row.debitTransactionId?.equals(original._id) === true
    ) {
      if (row.status === UNREDEEMED_PRIZE_STATUS.reversed) {
        return;
      }
      if (row.status === UNREDEEMED_PRIZE_STATUS.claimed) {
        throw claimedError();
      }
      await this.markReversed(operator, row, reason);
    }
  }

  /** 已領獎 → 未領獎(沖正了那筆兌獎入帳):清掉領獎欄位。 */
  private async unclaim(
    operator: OperatorContext,
    writer: OperatorContext,
    row: UnredeemedPrizeRecord,
  ): Promise<void> {
    const next = await this.prizes.findOneAndUpdate(
      writer,
      {
        _id: row._id,
        status: UNREDEEMED_PRIZE_STATUS.claimed,
        version: row.version,
      },
      {
        $set: {
          status: UNREDEEMED_PRIZE_STATUS.unclaimed,
          claimedAt: null,
          claimAmount: null,
          claimAccountId: null,
          claimTransactionId: null,
        },
        $inc: { version: 1 },
      },
    );
    if (next === null) {
      throw notUnclaimed(await this.prizes.findById(writer, row._id));
    }
    await this.audit.record(operator, {
      action: ACCOUNTS_AUDIT.unredeemedPrizeUnclaim,
      targetType: ACCOUNTS_AUDIT.unredeemedPrizeTarget,
      targetId: row._id,
      before: {
        status: row.status,
        claimTransactionId:
          row.claimTransactionId === null
            ? null
            : String(row.claimTransactionId),
      },
      after: { status: next.status },
    });
  }

  private writerOf(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
  ): Promise<OperatorContext> {
    return tenantBoundaryContext(this.orgs, operator, tenantId);
  }
}

/** 已領獎:要先沖正那筆兌獎入帳。 */
export function claimedError() {
  return validationError(
    "unredeemed prize has been claimed; reverse the redemption income first",
    ["id"],
    ACCOUNTS_REASONS.unredeemedPrizeClaimed,
  );
}

/** 狀態已被別人改了(已領獎 / 已沖正)。 */
export function notUnclaimed(latest: { status: string } | null) {
  return latest?.status === UNREDEEMED_PRIZE_STATUS.claimed
    ? claimedError()
    : validationError(
        "unredeemed prize is not unclaimed",
        ["id"],
        ACCOUNTS_REASONS.unredeemedPrizeNotUnclaimed,
      );
}
