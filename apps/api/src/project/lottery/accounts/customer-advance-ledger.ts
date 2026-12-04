import { Injectable } from "@nestjs/common";
import type { ClientSession, Types } from "mongoose";

import {
  CUSTOMER_ADVANCE_ACCOUNT_STATUS,
  type CustomerAdvanceSource,
  type CustomerAdvanceType,
  customerAdvanceBalanceOf,
} from "@repo/domain/project/lottery-accounts";

import type { Persisted } from "../../../database/base.repository";
import type { OperatorContext } from "../../../database/operator-context";
import { currentSession } from "../../../database/transaction";
import {
  type LotteryCustomerAdvanceAccountDocument,
  LotteryCustomerAdvanceAccountsRepository,
  type LotteryCustomerAdvanceTransactionDocument,
  LotteryCustomerAdvanceTransactionsRepository,
} from "../../database/lottery-accounts/lottery-accounts.repositories";
import {
  ACCOUNTS_REASONS,
  notFoundError,
  validationError,
} from "./accounts-error";
import { parseId } from "./accounts-util";

/** 給的 session,或進行中交易的 session(讀取可以不在交易內)。 */
function sessionOf(session?: ClientSession): ClientSession | undefined {
  return session ?? currentSession() ?? undefined;
}

export type CustomerAdvanceAccountRecord =
  Persisted<LotteryCustomerAdvanceAccountDocument>;
export type CustomerAdvanceTransactionRecord =
  Persisted<LotteryCustomerAdvanceTransactionDocument>;

/** 寫一筆客戶代墊款交易(交班結帳核准、看板收回 / 支付)。 */
export interface CustomerAdvanceEntryInput {
  operator: OperatorContext;
  account: CustomerAdvanceAccountRecord;
  type: CustomerAdvanceType;
  amount: number;
  source: CustomerAdvanceSource;
  occurredAt?: Date;
  cashPointId?: Types.ObjectId | null;
  shiftId?: Types.ObjectId | null;
  checkoutId?: Types.ObjectId | null;
  cashMovementId?: Types.ObjectId | null;
  note?: string | null;
}

/**
 * 客戶代墊款交易寫入與餘額(專案規格 10.5):交班結帳核准(`CheckoutService.apply`)與看板
 * (`StoreCashService` 的收回 / 支付)共用,**不檢查權限**(呼叫端各自守門;帳戶管理分頁只能沖正,C2)。
 */
@Injectable()
export class CustomerAdvanceLedger {
  constructor(
    private readonly accounts: LotteryCustomerAdvanceAccountsRepository,
    private readonly transactions: LotteryCustomerAdvanceTransactionsRepository,
  ) {}

  /** 看得到的帳戶;不存在 / 看不到 → `NOT_FOUND`。 */
  async mustFindAccount(
    operator: OperatorContext,
    id: string,
    session?: ClientSession,
  ): Promise<CustomerAdvanceAccountRecord> {
    const objectId = parseId(id);
    const account =
      objectId === null
        ? null
        : await this.accounts.findById(operator, objectId, {
            session: sessionOf(session),
          });
    if (!account) {
      throw notFoundError(`customer advance account not found: ${id}`);
    }
    return account;
  }

  /** 帳戶(不分狀態);不存在 = null(交班核准時記帳用)。 */
  findAccount(
    reader: OperatorContext,
    id: Types.ObjectId,
    session?: ClientSession,
  ): Promise<CustomerAdvanceAccountRecord | null> {
    return this.accounts.findById(reader, id, { session: sessionOf(session) });
  }

  /** 交班 / 看板要用的帳戶:使用中、而且是這家分店的;否則 `CUSTOMER_ADVANCE_ACCOUNT_NOT_USABLE`。 */
  async mustFindUsable(
    operator: OperatorContext,
    id: string,
    orgId: Types.ObjectId,
    field: string,
    session?: ClientSession,
  ): Promise<CustomerAdvanceAccountRecord> {
    const objectId = parseId(id);
    const account =
      objectId === null
        ? null
        : await this.accounts.findById(operator, objectId, {
            session: sessionOf(session),
          });
    if (
      account?.status !== CUSTOMER_ADVANCE_ACCOUNT_STATUS.active ||
      !account.orgId.equals(orgId)
    ) {
      throw validationError(
        "customer advance account is not usable here",
        [field],
        ACCOUNTS_REASONS.customerAdvanceNotUsable,
      );
    }
    return account;
  }

  /** 使用中的帳戶(某家分店;交班與看板的選單)。 */
  activeAccountsOf(
    operator: OperatorContext,
    orgId: Types.ObjectId,
  ): Promise<CustomerAdvanceAccountRecord[]> {
    return this.accounts.findMany(
      operator,
      { orgId, status: CUSTOMER_ADVANCE_ACCOUNT_STATUS.active },
      { sort: { name: 1, _id: 1 } },
    );
  }

  /** 各帳戶目前的餘額與交易筆數(`before` = 那個時點以前,不含)。 */
  async balancesOf(
    reader: OperatorContext,
    accountIds: readonly Types.ObjectId[],
    options: { before?: Date; session?: ClientSession } = {},
  ): Promise<Map<string, { balance: number; count: number }>> {
    const result = new Map<string, { balance: number; count: number }>();
    if (accountIds.length === 0) {
      return result;
    }
    const rows = await this.transactions.findMany(
      reader,
      {
        accountId: { $in: [...accountIds] },
        ...(options.before === undefined
          ? {}
          : { occurredAt: { $lt: options.before } }),
      },
      {
        select: "accountId type amount reversalOf",
        session: sessionOf(options.session),
      },
    );
    const grouped = new Map<string, CustomerAdvanceTransactionRecord[]>();
    for (const row of rows) {
      const key = String(row.accountId);
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    for (const [key, items] of grouped) {
      result.set(key, {
        balance: customerAdvanceBalanceOf(items),
        count: items.length,
      });
    }
    return result;
  }

  async record(
    session: ClientSession | undefined,
    input: CustomerAdvanceEntryInput,
  ): Promise<CustomerAdvanceTransactionRecord> {
    return this.transactions.create(
      input.operator,
      {
        orgId: input.account.orgId,
        accountId: input.account._id,
        occurredAt: input.occurredAt ?? new Date(),
        type: input.type,
        amount: input.amount,
        source: input.source,
        cashPointId: input.cashPointId ?? null,
        shiftId: input.shiftId ?? null,
        checkoutId: input.checkoutId ?? null,
        cashMovementId: input.cashMovementId ?? null,
        reversalOf: null,
        postCloseOf: null,
        note: input.note ?? null,
      },
      { session: sessionOf(session) },
    );
  }

  /** 沖正的那一筆:沿用原交易的類型、金額、分店、班次;`reversalOf` 指向原交易(唯一索引擋重複沖正)。 */
  async recordReversal(
    session: ClientSession | undefined,
    input: {
      operator: OperatorContext;
      original: CustomerAdvanceTransactionRecord;
      cashMovementId: Types.ObjectId | null;
      postCloseOf: Types.ObjectId | null;
      note: string;
    },
  ): Promise<CustomerAdvanceTransactionRecord> {
    const { original } = input;
    return this.transactions.create(
      input.operator,
      {
        orgId: original.orgId,
        accountId: original.accountId,
        occurredAt: new Date(),
        type: original.type,
        amount: original.amount,
        source: original.source,
        cashPointId: original.cashPointId,
        shiftId: original.shiftId,
        checkoutId: original.checkoutId,
        cashMovementId: input.cashMovementId,
        reversalOf: original._id,
        postCloseOf: input.postCloseOf,
        note: input.note,
      },
      { session: sessionOf(session) },
    );
  }

  // ---- 帳戶主檔 ----

  findAccounts(
    operator: OperatorContext,
    filter: Record<string, unknown>,
  ): Promise<CustomerAdvanceAccountRecord[]> {
    return this.accounts.findMany(operator, filter, {
      sort: { status: 1, orgId: 1, name: 1, _id: 1 },
    });
  }

  createAccount(
    operator: OperatorContext,
    values: {
      orgId: Types.ObjectId;
      name: string;
      phone: string | null;
      status: CustomerAdvanceAccountRecord["status"];
      note: string | null;
    },
  ): Promise<CustomerAdvanceAccountRecord> {
    return this.accounts.create(operator, values, {
      session: sessionOf(),
    });
  }

  updateAccount(
    operator: OperatorContext,
    id: Types.ObjectId,
    set: Record<string, unknown>,
  ): Promise<CustomerAdvanceAccountRecord | null> {
    return this.accounts.updateById(operator, id, { $set: set });
  }

  async deleteAccount(
    operator: OperatorContext,
    id: Types.ObjectId,
  ): Promise<boolean> {
    return Boolean(await this.accounts.softDeleteById(operator, id));
  }

  /** 各帳戶最近一筆交易(清單的「最近一筆」)。 */
  async latestOf(
    reader: OperatorContext,
    accountIds: readonly Types.ObjectId[],
  ): Promise<Map<string, CustomerAdvanceTransactionRecord>> {
    const result = new Map<string, CustomerAdvanceTransactionRecord>();
    if (accountIds.length === 0) {
      return result;
    }
    const rows = await this.transactions.findMany(
      reader,
      { accountId: { $in: [...accountIds] } },
      { sort: { occurredAt: -1, _id: -1 } },
    );
    for (const row of rows) {
      const key = String(row.accountId);
      if (!result.has(key)) {
        result.set(key, row);
      }
    }
    return result;
  }
}
