import { Injectable } from "@nestjs/common";
import { Types } from "mongoose";

import {
  displayTicketKey,
  parseTicketInput,
  ticketKeyOf,
} from "@repo/domain/project/lottery";
import {
  ACCOUNTS_PERMISSIONS,
  BANK_TRANSACTION_TYPE,
  UNREDEEMED_PRIZE_LIMITS as LIMITS,
  UNREDEEMED_PRIZE_PHOTO_UPLOAD_PURPOSE,
  UNREDEEMED_PRIZE_REF_TYPE,
  UNREDEEMED_PRIZE_STATUS,
  UNREDEEMED_PRIZE_STATUSES,
  type UnredeemedPrizeStatus,
  unredeemedPrizeAmountsOf,
} from "@repo/domain/project/lottery-accounts";

import { AuditService } from "../../../audit/audit.service";
import { OrgsRepository } from "../../../database/database.module";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { tenantIdOfOrg } from "../../../database/tenant-id";
import { TransactionService } from "../../../database/transaction";
import { isUploadPathOf } from "../../../storage/upload-rules";
import {
  LotteryBankAccountsRepository,
  LotteryUnredeemedPrizesRepository,
} from "../../database/lottery-accounts/lottery-accounts.repositories";
import { LotteryTicketsRepository } from "../../database/lottery-inventory/lottery-inventory.repository";
import { TICKET_LOCK_SOURCE } from "../../database/lottery-redemptions/lottery-ticket-lock.schema";
import {
  type LockedTicket,
  TicketLockedError,
  TicketLocks,
} from "../redemption/ticket-locks";
import { SettlementService } from "../settlement/settlement.service";
import { AccountNames } from "./account-names";
import { AccountsAccess, type AccountsGrant } from "./accounts-access";
import { ACCOUNTS_AUDIT } from "./accounts-audit";
import {
  ACCOUNTS_REASONS,
  FieldErrors,
  notFoundError,
  validationError,
} from "./accounts-error";
import { firstOf, parseId, trimmed } from "./accounts-util";
import { BankTransactionsService } from "./bank-transactions.service";
import type {
  ClaimLotteryUnredeemedPrizeInput,
  LotteryUnredeemedPrizesInput,
  RecordLotteryUnredeemedPrizeInput,
  ReverseLotteryUnredeemedPrizeInput,
} from "./dto/lottery-unredeemed-prize.input";
import type { LotteryAccountsRefModel } from "./models/lottery-bank-account.model";
import type {
  LotteryUnredeemedPrizeModel,
  LotteryUnredeemedPrizesPayload,
} from "./models/lottery-unredeemed-prize.model";
import { PeriodLock } from "./period-lock";
import {
  UnredeemedPrizeLinks,
  type UnredeemedPrizeRecord,
  notUnclaimed,
} from "./unredeemed-prize-links";

/** 上傳用途:銀未兌照片(`project/upload-purposes.ts`)。 */
const PHOTO_PURPOSE = UNREDEEMED_PRIZE_PHOTO_UPLOAD_PURPOSE;

/** 刷到的刮刮樂編號(檢查過)。 */
interface ParsedTicket extends LockedTicket {
  ticketLabel: string;
  /** 登記分店持有這一張(`lottery_tickets` 在那家店有這張) */
  isOwnStore: boolean;
}

/** 登記的金額(檢查過;稅額缺席 = 系統算的)。 */
interface ParsedAmounts {
  prizeAmount: number;
  incomeTax: number;
  stampTax: number;
  payoutAmount: number;
  system: { incomeTax: number; stampTax: number; payout: number };
}

/**
 * 銀未兌(`accounts` → 銀未兌分頁;客戶回饋 2026-12 B5–B9、M-3,正本 `docs/modules/project/accounts.md`「銀未兌」)。
 *
 * - **範圍**:歸屬一家分店,照可見範圍讀寫(分店看自己的、總部看全部);看不到 → `NOT_FOUND`
 * - 讀 `view-unredeemed-prizes`;登記與 [已領獎] `record-unredeemed-prize`;[沖正] `reverse-unredeemed-prize`
 * - **登記**:日期不能是已關帳的月份(`PeriodLock`);照片必填(上傳用途「銀未兌照片」);稅額缺席 = 系統算的(B5);
 *   刮刮樂編號選填,填了同一個交易先上票號鎖(與店面兌獎共用,B7);選了扣款帳戶(使用中、使用組織包含那家分店)
 *   → 同一個交易記銀行支出「銀未兌」(金額 = 給客戶金額)
 * - **[已領獎]**:未領獎才能按;領獎日期不能是已關帳的月份;記銀行「兌獎入帳」(`refType` = 銀未兌),狀態「已領獎」
 * - **[沖正]**:未領獎才能按(已領獎要先在銀行帳戶沖正那筆入帳);狀態「已沖正」、扣款的那筆一起反向、釋放票號鎖
 */
@Injectable()
export class UnredeemedPrizesService {
  constructor(
    private readonly prizes: LotteryUnredeemedPrizesRepository,
    private readonly bankAccounts: LotteryBankAccountsRepository,
    private readonly tickets: LotteryTicketsRepository,
    private readonly orgs: OrgsRepository,
    private readonly bank: BankTransactionsService,
    private readonly settlement: SettlementService,
    private readonly links: UnredeemedPrizeLinks,
    private readonly locks: TicketLocks,
    private readonly periodLock: PeriodLock,
    private readonly names: AccountNames,
    private readonly access: AccountsAccess,
    private readonly audit: AuditService,
    private readonly tx: TransactionService,
  ) {}

  // ---- 讀 ----

  async list(
    operator: OperatorContext,
    input: LotteryUnredeemedPrizesInput,
  ): Promise<LotteryUnredeemedPrizesPayload> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.viewUnredeemedPrizes,
    );
    const orgId = parseId(input.orgId);
    const range = {
      ...(input.from == null ? {} : { $gte: input.from }),
      ...(input.to == null ? {} : { $lt: input.to }),
    };
    const rows = await this.prizes.findMany(
      operator,
      {
        ...(orgId === null ? {} : { orgId }),
        ...(isStatus(input.status) ? { status: input.status } : {}),
        ...(Object.keys(range).length === 0 ? {} : { occurredAt: range }),
      },
      { sort: { occurredAt: -1, createdAt: -1, _id: -1 } },
    );
    const items = await this.toModels(operator, grant, rows);
    const unclaimed = rows.filter(
      (row) => row.status === UNREDEEMED_PRIZE_STATUS.unclaimed,
    );
    return {
      items,
      totalCount: items.length,
      unclaimedCount: unclaimed.length,
      unclaimedPayout: unclaimed.reduce(
        (sum, row) => sum + row.payoutAmount,
        0,
      ),
    };
  }

  async get(
    operator: OperatorContext,
    id: string,
  ): Promise<{ item: LotteryUnredeemedPrizeModel; photoPath: string }> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.viewUnredeemedPrizes,
    );
    const row = await this.mustFind(operator, id);
    return {
      item: firstOf(await this.toModels(operator, grant, [row])),
      photoPath: row.photoPath,
    };
  }

  /** 登記 / [已領獎] 的帳戶選項:那家分店能用的使用中帳戶(使用組織包含它;操作者看得到的)。 */
  async accountOptions(
    operator: OperatorContext,
    orgIdText: string,
  ): Promise<{ id: string; label: string }[]> {
    await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.recordUnredeemedPrize,
    );
    const org = await this.mustOrg(operator, orgIdText, "orgId");
    return this.settlement.usableAccountsOf(
      operator,
      tenantIdOfOrg(org),
      org._id,
    );
  }

  // ---- 寫 ----

  async record(
    operator: OperatorContext,
    input: RecordLotteryUnredeemedPrizeInput,
  ): Promise<LotteryUnredeemedPrizeModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.recordUnredeemedPrize,
    );
    const errors = new FieldErrors();
    const amounts = amountsOf(input, errors);
    const note = trimmed(input.note);
    if ((note?.length ?? 0) > LIMITS.note) {
      errors.add("note");
    }
    const debitAccountId = parseId(input.debitAccountId);
    if (input.debitAccountId != null && debitAccountId === null) {
      errors.add("debitAccountId");
    }
    const debitAmount = debitAmountOf(
      input,
      debitAccountId,
      amounts.payoutAmount,
      errors,
    );
    errors.throwIfAny("unredeemed prize input is invalid");
    if (!isUploadPathOf(PHOTO_PURPOSE, input.photoPath)) {
      throw validationError(
        "photo is not an unredeemed prize photo",
        ["photoPath"],
        ACCOUNTS_REASONS.unredeemedPrizePhotoInvalid,
      );
    }
    const org = await this.mustOrg(operator, input.orgId, "orgId");
    const tenantId = tenantIdOfOrg(org);
    await this.periodLock.assertPeriodOpen(
      tenantId,
      input.occurredAt,
      "occurredAt",
    );
    const ticket = await this.parseTicket(
      operator,
      tenantId,
      org._id,
      input.ticketCode,
    );
    if (ticket !== null) {
      await this.assertNotLocked(operator, ticket);
    }
    const account =
      debitAccountId === null
        ? null
        : await this.mustUsableAccount(
            operator,
            tenantId,
            debitAccountId,
            org._id,
            "debitAccountId",
          );
    const id = new Types.ObjectId();
    const created = await this.withLockGuard(operator, ticket, () =>
      this.tx.withTransaction(async () => {
        if (ticket !== null) {
          await this.locks.lock(operator, ticket, {
            orgId: org._id,
            source: TICKET_LOCK_SOURCE.unredeemedPrize,
            sourceId: id,
          });
        }
        const debit =
          account === null
            ? null
            : await this.bank.write(operator, {
                account,
                type: BANK_TRANSACTION_TYPE.unredeemedPrize,
                direction: "out",
                amount: debitAmount ?? amounts.payoutAmount,
                occurredAt: input.occurredAt,
                branchOrgId: org._id,
                refType: UNREDEEMED_PRIZE_REF_TYPE,
                refId: id,
                summary: summaryOf(ticket?.ticketLabel ?? null),
                note,
              });
        const row = await this.prizes.create(operator, {
          _id: id,
          orgId: org._id,
          occurredAt: input.occurredAt,
          photoPath: input.photoPath,
          prizeAmount: amounts.prizeAmount,
          incomeTax: amounts.incomeTax,
          stampTax: amounts.stampTax,
          payoutAmount: amounts.payoutAmount,
          systemIncomeTax: amounts.system.incomeTax,
          systemStampTax: amounts.system.stampTax,
          systemPayoutAmount: amounts.system.payout,
          gameCode: ticket?.gameCode ?? null,
          bookNo: ticket?.bookNo ?? null,
          ticketNo: ticket?.ticketNo ?? null,
          ticketLabel: ticket?.ticketLabel ?? null,
          isOwnStore: ticket?.isOwnStore ?? null,
          debitAccountId: account?._id ?? null,
          debitAmount: account === null ? null : debitAmount,
          debitTransactionId: debit?._id ?? null,
          status: UNREDEEMED_PRIZE_STATUS.unclaimed,
          claimedAt: null,
          claimAmount: null,
          claimAccountId: null,
          claimTransactionId: null,
          reversedAt: null,
          reversedBy: null,
          reverseReason: null,
          note,
          version: 0,
        });
        await this.audit.record(operator, {
          action: ACCOUNTS_AUDIT.unredeemedPrizeCreate,
          targetType: ACCOUNTS_AUDIT.unredeemedPrizeTarget,
          targetId: row._id,
          after: {
            orgId: String(org._id),
            occurredAt: row.occurredAt,
            prizeAmount: row.prizeAmount,
            incomeTax: row.incomeTax,
            stampTax: row.stampTax,
            payoutAmount: row.payoutAmount,
            ticketLabel: row.ticketLabel,
            debitAmount: row.debitAmount,
            debitTransactionId: debit === null ? null : String(debit._id),
          },
        });
        return row;
      }),
    );
    return firstOf(await this.toModels(operator, grant, [created]));
  }

  async claim(
    operator: OperatorContext,
    input: ClaimLotteryUnredeemedPrizeInput,
  ): Promise<LotteryUnredeemedPrizeModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.recordUnredeemedPrize,
    );
    const row = await this.mustFind(operator, input.id);
    if (row.status !== UNREDEEMED_PRIZE_STATUS.unclaimed) {
      throw notUnclaimed(row);
    }
    if (!Number.isInteger(input.amount) || input.amount <= 0) {
      throw validationError("amount must be a positive integer", ["amount"]);
    }
    const accountId = parseId(input.accountId);
    if (accountId === null) {
      throw validationError("account is required", ["accountId"]);
    }
    await this.periodLock.assertPeriodOpen(
      row.tenantId,
      input.claimedAt,
      "claimedAt",
    );
    const account = await this.mustUsableAccount(
      operator,
      row.tenantId,
      accountId,
      row.orgId,
      "accountId",
    );
    const claimed = await this.tx.withTransaction(async () => {
      const income = await this.bank.write(operator, {
        account,
        type: BANK_TRANSACTION_TYPE.redemptionIncome,
        direction: "in",
        amount: input.amount,
        occurredAt: input.claimedAt,
        branchOrgId: row.orgId,
        refType: UNREDEEMED_PRIZE_REF_TYPE,
        refId: row._id,
        summary: summaryOf(row.ticketLabel),
      });
      const next = await this.prizes.findOneAndUpdate(
        operator,
        {
          _id: row._id,
          status: UNREDEEMED_PRIZE_STATUS.unclaimed,
          version: row.version,
        },
        {
          $set: {
            status: UNREDEEMED_PRIZE_STATUS.claimed,
            claimedAt: input.claimedAt,
            claimAmount: input.amount,
            claimAccountId: account._id,
            claimTransactionId: income._id,
          },
          $inc: { version: 1 },
        },
      );
      if (next === null) {
        throw notUnclaimed(await this.prizes.findById(operator, row._id));
      }
      await this.audit.record(operator, {
        action: ACCOUNTS_AUDIT.unredeemedPrizeClaim,
        targetType: ACCOUNTS_AUDIT.unredeemedPrizeTarget,
        targetId: row._id,
        before: { status: row.status },
        after: {
          status: next.status,
          claimedAt: input.claimedAt,
          amount: input.amount,
          claimTransactionId: String(income._id),
        },
      });
      return next;
    });
    return firstOf(await this.toModels(operator, grant, [claimed]));
  }

  async reverse(
    operator: OperatorContext,
    input: ReverseLotteryUnredeemedPrizeInput,
  ): Promise<LotteryUnredeemedPrizeModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.reverseUnredeemedPrize,
    );
    const reason = trimmed(input.reason);
    if (reason === null || reason.length > LIMITS.reason) {
      throw validationError("reason is required", ["reason"]);
    }
    const row = await this.mustFind(operator, input.id);
    if (row.status !== UNREDEEMED_PRIZE_STATUS.unclaimed) {
      throw notUnclaimed(row);
    }
    const reversed = await this.tx.withTransaction(async () => {
      // 先改狀態(條件更新擋下同時按的後到者),再沖扣款:`onBankReversal` 看到已沖正就不再動
      const next = await this.links.markReversed(operator, row, reason);
      if (row.debitTransactionId !== null) {
        const debit = await this.bank.findInTenant(
          operator,
          row.tenantId,
          row.debitTransactionId,
        );
        if (debit !== null) {
          await this.bank.reverseRecord(operator, debit, reason);
        }
      }
      return next;
    });
    return firstOf(await this.toModels(operator, grant, [reversed]));
  }

  // ---- 內部 ----

  private async mustFind(
    operator: OperatorContext,
    id: string,
  ): Promise<UnredeemedPrizeRecord> {
    const prizeId = parseId(id);
    const found =
      prizeId === null ? null : await this.prizes.findById(operator, prizeId);
    if (!found) {
      throw notFoundError(`unredeemed prize not found: ${id}`);
    }
    return found;
  }

  /** 分店要在可見範圍內;看不到 → `VALIDATION_FAILED`(欄位 `field`)。 */
  private async mustOrg(
    operator: OperatorContext,
    idText: string,
    field: string,
  ): Promise<{ _id: Types.ObjectId; ancestors: readonly Types.ObjectId[] }> {
    const orgId = parseId(idText);
    const org =
      orgId === null || !isOrgVisible(operator, orgId)
        ? null
        : await this.orgs.findById(operator, orgId);
    if (org === null) {
      throw validationError(`org not found: ${idText}`, [field]);
    }
    return { _id: org._id, ancestors: org.ancestors };
  }

  /** 帳戶要看得到、使用中、使用組織包含那家分店(與付款同一個判準)。 */
  private async mustUsableAccount(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    accountId: Types.ObjectId,
    orgId: Types.ObjectId,
    field: string,
  ) {
    const account = await this.bankAccounts.findById(operator, accountId);
    if (account === null) {
      throw validationError("account not found", [field]);
    }
    if (account.status !== "active") {
      throw validationError(
        "bank account is inactive",
        [field],
        ACCOUNTS_REASONS.accountInactive,
      );
    }
    if (
      !(await this.settlement.isAccountUsable(
        tenantId,
        accountId,
        orgId,
        operator,
      ))
    ) {
      throw validationError(
        "bank account is not used by this branch",
        [field],
        ACCOUNTS_REASONS.accountNotUsable,
      );
    }
    return account;
  }

  /**
   * 刮刮樂編號(選填):背面編號帶遊戲代號;正面編號 / 條碼只有本號 + 張號,用這家店持有的張對到唯一的遊戲
   * (對不到 → 請刷背面編號;別家店的刮刮樂一律刷背面)。空白 = null。
   */
  private async parseTicket(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    orgId: Types.ObjectId,
    code: string | null | undefined,
  ): Promise<ParsedTicket | null> {
    const text = trimmed(code);
    if (text === null) {
      return null;
    }
    const parsed =
      text.length > LIMITS.ticketCode ? null : parseTicketInput(text);
    if (parsed === null) {
      throw validationError(
        "not a ticket code",
        ["ticketCode"],
        ACCOUNTS_REASONS.ticketCodeInvalid,
      );
    }
    // 登記分店持有的張:帳戶管理的人不一定看得到庫存,以租戶為邊界、釘那家分店反查
    const reader =
      tenantId === null
        ? operator
        : await tenantBoundaryContext(this.orgs, operator, tenantId);
    let gameCode = parsed.gameCode ?? null;
    if (gameCode === null) {
      const candidates = await this.tickets.findMany(
        reader,
        { orgId, bookNo: parsed.bookNo, ticketNo: parsed.ticketNo },
        { select: "ticketKey" },
      );
      const codes = [
        ...new Set(
          candidates.map((ticket) => ticket.ticketKey.split("-", 1)[0]),
        ),
      ];
      if (codes.length !== 1 || codes[0] === undefined) {
        throw validationError(
          "scan the back code",
          ["ticketCode"],
          ACCOUNTS_REASONS.ticketCodeNeedsBack,
        );
      }
      gameCode = codes[0];
    }
    const own = await this.tickets.findOne(
      reader,
      {
        orgId,
        ticketKey: ticketKeyOf(gameCode, parsed.bookNo, parsed.ticketNo),
      },
      { select: "_id" },
    );
    return {
      tenantId,
      gameCode,
      bookNo: parsed.bookNo,
      ticketNo: parsed.ticketNo,
      ticketLabel: displayTicketKey(gameCode, parsed.bookNo, parsed.ticketNo),
      isOwnStore: own !== null,
    };
  }

  private async assertNotLocked(
    operator: OperatorContext,
    ticket: ParsedTicket,
  ): Promise<void> {
    if ((await this.locks.holderOf(operator, ticket)) !== null) {
      throw ticketRedeemedError();
    }
  }

  /** 票號鎖擋下同時登記同一張的後到者(交易已回復)→ 同一個錯誤。 */
  private async withLockGuard<T>(
    operator: OperatorContext,
    ticket: ParsedTicket | null,
    run: () => Promise<T>,
  ): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (ticket !== null && error instanceof TicketLockedError) {
        throw ticketRedeemedError();
      }
      throw error;
    }
  }

  private async toModels(
    operator: OperatorContext,
    grant: AccountsGrant,
    rows: readonly UnredeemedPrizeRecord[],
  ): Promise<LotteryUnredeemedPrizeModel[]> {
    if (rows.length === 0) {
      return [];
    }
    const tenantId = rows[0]?.tenantId ?? null;
    const [orgNames, userNames, accountLabels] = await Promise.all([
      this.names.orgNames(
        operator,
        tenantId,
        rows.map((row) => row.orgId),
      ),
      this.names.userNames(
        operator,
        tenantId,
        rows.map((row) => row.createdBy),
      ),
      this.accountLabelsOf(
        operator,
        tenantId,
        rows.flatMap((row) => [row.debitAccountId, row.claimAccountId]),
      ),
    ]);
    const canRecord = grant.has(ACCOUNTS_PERMISSIONS.recordUnredeemedPrize);
    const canReverse = grant.has(ACCOUNTS_PERMISSIONS.reverseUnredeemedPrize);
    const accountOf = (id: Types.ObjectId | null) =>
      id === null
        ? null
        : { id: String(id), label: accountLabels.get(String(id)) ?? "" };
    return rows.map((row) => {
      const unclaimed = row.status === UNREDEEMED_PRIZE_STATUS.unclaimed;
      const creatorKey = row.createdBy == null ? null : String(row.createdBy);
      const org: LotteryAccountsRefModel = {
        id: String(row.orgId),
        name: orgNames.get(String(row.orgId)) ?? "",
      };
      return {
        id: String(row._id),
        org,
        occurredAt: row.occurredAt,
        prizeAmount: row.prizeAmount,
        incomeTax: row.incomeTax,
        stampTax: row.stampTax,
        payoutAmount: row.payoutAmount,
        systemIncomeTax: row.systemIncomeTax,
        systemStampTax: row.systemStampTax,
        systemPayoutAmount: row.systemPayoutAmount,
        ticketLabel: row.ticketLabel,
        isOwnStore: row.ticketLabel === null ? null : (row.isOwnStore ?? null),
        debitAccount: accountOf(row.debitAccountId),
        debitAmount:
          row.debitAccountId === null
            ? null
            : (row.debitAmount ?? row.payoutAmount),
        debitTransactionId:
          row.debitTransactionId === null
            ? null
            : String(row.debitTransactionId),
        status: UNREDEEMED_PRIZE_STATUSES.includes(row.status)
          ? row.status
          : UNREDEEMED_PRIZE_STATUS.unclaimed,
        claimedAt: row.claimedAt,
        claimAmount: row.claimAmount,
        claimAccount: accountOf(row.claimAccountId),
        claimTransactionId:
          row.claimTransactionId === null
            ? null
            : String(row.claimTransactionId),
        reversedAt: row.reversedAt,
        reverseReason: row.reverseReason,
        note: row.note,
        createdBy:
          creatorKey === null
            ? null
            : { id: creatorKey, name: userNames.get(creatorKey) ?? "" },
        createdAt: row.createdAt,
        abilities: {
          canClaim: canRecord && unclaimed,
          canReverse: canReverse && unclaimed,
        },
      };
    });
  }

  /** 扣款 / 入帳帳戶的名稱(看得到銀未兌就看得到它選的帳戶名稱;以租戶邊界讀)。 */
  private async accountLabelsOf(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    ids: readonly (Types.ObjectId | null)[],
  ): Promise<Map<string, string>> {
    const unique = [
      ...new Map(
        ids.flatMap((id) => (id === null ? [] : [[String(id), id] as const])),
      ).values(),
    ];
    if (unique.length === 0) {
      return new Map();
    }
    const reader = await tenantBoundaryContext(this.orgs, operator, tenantId);
    const found = await this.bankAccounts.findMany(
      reader,
      { _id: { $in: unique } },
      { select: "label" },
    );
    return new Map(
      found.map((account) => [String(account._id), account.label]),
    );
  }
}

/** 銀行交易的摘要:「銀未兌 5164-056527-031」(沒填編號 = 「銀未兌」)。 */
function summaryOf(ticketLabel: string | null): string {
  return ticketLabel === null ? "銀未兌" : `銀未兌 ${ticketLabel}`;
}

function ticketRedeemedError() {
  return validationError(
    "this ticket has been redeemed",
    ["ticketCode"],
    ACCOUNTS_REASONS.ticketAlreadyRedeemed,
  );
}

function isStatus(
  value: string | null | undefined,
): value is UnredeemedPrizeStatus {
  return (
    UNREDEEMED_PRIZE_STATUSES as readonly (string | null | undefined)[]
  ).includes(value);
}

function isAmount(value: number, min: number): boolean {
  return Number.isInteger(value) && value >= min;
}

/**
 * 扣款金額:選了扣款帳戶時缺席 = 給客戶金額,給了要是 1 ~ 給客戶金額的整數;沒選扣款帳戶卻給了 → 錯誤。
 */
function debitAmountOf(
  input: RecordLotteryUnredeemedPrizeInput,
  debitAccountId: Types.ObjectId | null,
  payoutAmount: number,
  errors: FieldErrors,
): number | null {
  const given = input.debitAmount ?? null;
  if (debitAccountId === null) {
    if (given !== null && input.debitAccountId == null) {
      errors.add("debitAmount");
    }
    return null;
  }
  const amount = given ?? payoutAmount;
  if (!isAmount(amount, 1) || amount > payoutAmount) {
    errors.add("debitAmount");
  }
  return amount;
}

/** 金額欄位:中獎金額正整數;稅額缺席 = 系統算的、給了要是 ≥ 0 的整數;給客戶金額 1 ~ 中獎金額。 */
function amountsOf(
  input: RecordLotteryUnredeemedPrizeInput,
  errors: FieldErrors,
): ParsedAmounts {
  if (!isAmount(input.prizeAmount, 1)) {
    errors.add("prizeAmount");
  }
  const system = unredeemedPrizeAmountsOf(input.prizeAmount);
  const incomeTax = input.incomeTax ?? system.incomeTax;
  const stampTax = input.stampTax ?? system.stampTax;
  if (!isAmount(incomeTax, 0)) {
    errors.add("incomeTax");
  }
  if (!isAmount(stampTax, 0)) {
    errors.add("stampTax");
  }
  const payoutAmount =
    input.payoutAmount ?? input.prizeAmount - incomeTax - stampTax;
  if (!isAmount(payoutAmount, 1) || payoutAmount > input.prizeAmount) {
    errors.add("payoutAmount");
  }
  return {
    prizeAmount: input.prizeAmount,
    incomeTax,
    stampTax,
    payoutAmount,
    system,
  };
}
