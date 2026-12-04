import { Injectable } from "@nestjs/common";

import { STORE_PERMISSIONS } from "@repo/domain/project/lottery";
import {
  ACCOUNTS_PERMISSIONS,
  CUSTOMER_ADVANCE_ACCOUNT_STATUSES,
  type CustomerAdvanceAccountStatus,
  CUSTOMER_ADVANCE_LIMITS as LIMITS,
  customerAdvanceEffectOf,
} from "@repo/domain/project/lottery-accounts";

import { AuditService } from "../../../audit/audit.service";
import { authError } from "../../../auth/auth-error";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { TransactionService } from "../../../database/transaction";
import { RealtimePublisher } from "../../../realtime/realtime-publisher.service";
import { LotteryCustomerAdvanceTransactionsRepository } from "../../database/lottery-accounts/lottery-accounts.repositories";
import { LotteryCashPointsRepository } from "../../database/lottery-cash-points/lottery-cash-points.repository";
import { LotteryShiftsRepository } from "../../database/lottery-store/lottery-shifts.repository";
import { CashLedgerService } from "../cash/cash-ledger.service";
import { publishStoreBoard } from "../store/store-board-signal";
import { AccountNames } from "./account-names";
import { AccountsAccess, type AccountsGrant } from "./accounts-access";
import { ACCOUNTS_AUDIT } from "./accounts-audit";
import {
  ACCOUNTS_REASONS,
  FieldErrors,
  isDuplicateKeyError,
  notFoundError,
  validationError,
} from "./accounts-error";
import { firstOf, parseId, trimmed } from "./accounts-util";
import {
  type CustomerAdvanceAccountRecord,
  CustomerAdvanceLedger,
  type CustomerAdvanceTransactionRecord,
} from "./customer-advance-ledger";
import type {
  CreateLotteryCustomerAdvanceAccountInput,
  LotteryCustomerAdvanceAccountsInput,
  LotteryCustomerAdvanceTransactionsInput,
  ReverseLotteryCustomerAdvanceInput,
  UpdateLotteryCustomerAdvanceAccountInput,
} from "./dto/lottery-customer-advance.input";
import type {
  LotteryCustomerAdvanceAccountModel,
  LotteryCustomerAdvanceAccountOptionModel,
  LotteryCustomerAdvanceTransactionModel,
  LotteryCustomerAdvanceTransactionsPayload,
} from "./models/lottery-customer-advance.model";

interface AccountValues {
  name: string;
  phone: string | null;
  status: CustomerAdvanceAccountStatus;
  note: string | null;
}

function checkValues(values: AccountValues, errors: FieldErrors): void {
  if (values.name === "" || values.name.length > LIMITS.name) {
    errors.add("name");
  }
  if ((values.phone?.length ?? 0) > LIMITS.phone) {
    errors.add("phone");
  }
  if (!CUSTOMER_ADVANCE_ACCOUNT_STATUSES.includes(values.status)) {
    errors.add("status");
  }
  if ((values.note?.length ?? 0) > LIMITS.note) {
    errors.add("note");
  }
}

const REVERSE_REASON_LIMIT = 200;

/**
 * 客戶代墊款帳戶(`accounts` → 客戶代墊款分頁與帳戶詳情;專案規格 10.5,正本
 * `docs/modules/project/accounts.md`「客戶代墊款」)。
 *
 * - **範圍**:帳戶歸屬一家分店(C1),照可見範圍讀寫;看不到 → `NOT_FOUND`
 * - 讀取 `view-customer-advances`;新增 / 編輯 / 停用 / 刪除 `edit-customer-advance-account`;沖正 `reverse-customer-advance`
 * - **只能沖正**(C2):交易只從交班結帳(代墊、應付客戶)與看板(收回、支付)進來
 * - 沖正看板的收回 / 支付 → 同一個交易沖正那筆現金流水;那一班已送出交班 → 記成那一班的事後更正(C3)
 */
@Injectable()
export class CustomerAdvancesService {
  constructor(
    private readonly ledger: CustomerAdvanceLedger,
    private readonly transactions: LotteryCustomerAdvanceTransactionsRepository,
    private readonly shifts: LotteryShiftsRepository,
    private readonly cashPoints: LotteryCashPointsRepository,
    private readonly cashLedger: CashLedgerService,
    private readonly names: AccountNames,
    private readonly access: AccountsAccess,
    private readonly audit: AuditService,
    private readonly tx: TransactionService,
    private readonly realtime: RealtimePublisher,
  ) {}

  // ---- 讀 ----

  async list(
    operator: OperatorContext,
    input: LotteryCustomerAdvanceAccountsInput,
  ): Promise<LotteryCustomerAdvanceAccountModel[]> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.viewCustomerAdvances,
    );
    const orgId = parseId(input.orgId);
    const rows = await this.accountsOf(operator, {
      ...(orgId === null ? {} : { orgId }),
      ...(input.status ? { status: input.status } : {}),
    });
    return this.toModels(operator, grant, rows);
  }

  async get(
    operator: OperatorContext,
    id: string,
  ): Promise<LotteryCustomerAdvanceAccountModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.viewCustomerAdvances,
    );
    const account = await this.ledger.mustFindAccount(operator, id);
    return firstOf(await this.toModels(operator, grant, [account]));
  }

  /**
   * 交班結帳第 ③ 步與看板 [客戶代墊款 ▾] 的帳戶選單:某家分店使用中的帳戶 + 目前餘額。
   * 要有 `store.checkout`、`store.customer-cash` 或 `accounts.view-customer-advances` 其中一條。
   */
  async options(
    operator: OperatorContext,
    orgIdText: string,
  ): Promise<LotteryCustomerAdvanceAccountOptionModel[]> {
    const grant = await this.access.grantOf(operator);
    if (
      ![
        STORE_PERMISSIONS.checkout,
        STORE_PERMISSIONS.customerCash,
        ACCOUNTS_PERMISSIONS.viewCustomerAdvances,
      ].some((key) => grant.has(key))
    ) {
      throw authError("FORBIDDEN", "Missing permission store.customer-cash");
    }
    const orgId = parseId(orgIdText);
    if (orgId === null || !isOrgVisible(operator, orgId)) {
      return [];
    }
    const rows = await this.ledger.activeAccountsOf(operator, orgId);
    const balances = await this.ledger.balancesOf(
      operator,
      rows.map((row) => row._id),
    );
    return rows.map((row) => ({
      id: String(row._id),
      name: row.name,
      balance: balances.get(String(row._id))?.balance ?? 0,
    }));
  }

  async transactionsOf(
    operator: OperatorContext,
    input: LotteryCustomerAdvanceTransactionsInput,
  ): Promise<LotteryCustomerAdvanceTransactionsPayload> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.viewCustomerAdvances,
    );
    const account = await this.ledger.mustFindAccount(
      operator,
      input.accountId,
    );
    const all = await this.transactions.findMany(
      operator,
      { accountId: account._id },
      { sort: { occurredAt: 1, _id: 1 } },
    );
    const reversedIds = new Set(
      all.flatMap((row) =>
        row.reversalOf === null ? [] : [String(row.reversalOf)],
      ),
    );
    let running = 0;
    const withBalance = all.map((row) => {
      running += customerAdvanceEffectOf(row);
      return { row, balanceAfter: running };
    });
    const type = input.type ?? null;
    const picked = withBalance.filter(
      ({ row }) =>
        (input.from == null || row.occurredAt >= input.from) &&
        (input.to == null || row.occurredAt < input.to) &&
        (type === null || row.type === type),
    );
    let increase = 0;
    let decrease = 0;
    for (const { row } of picked) {
      const effect = customerAdvanceEffectOf(row);
      if (effect > 0) {
        increase += effect;
      } else {
        decrease -= effect;
      }
    }
    const cashPoints = await this.cashPoints.findMany(operator, {
      _id: {
        $in: picked.flatMap(({ row }) =>
          row.cashPointId === null ? [] : [row.cashPointId],
        ),
      },
    });
    const cashPointNames = new Map(
      cashPoints.map((point) => [String(point._id), point.name]),
    );
    const userNames = await this.names.userNames(
      operator,
      account.tenantId,
      picked.map(({ row }) => row.createdBy),
    );
    const canReverse = grant.has(ACCOUNTS_PERMISSIONS.reverseCustomerAdvance);
    const items: LotteryCustomerAdvanceTransactionModel[] = picked
      .toReversed()
      .map(({ row, balanceAfter }) => {
        const reversed = reversedIds.has(String(row._id));
        return {
          id: String(row._id),
          occurredAt: row.occurredAt,
          type: row.type,
          source: row.source,
          amount: row.amount,
          effect: customerAdvanceEffectOf(row),
          balanceAfter,
          cashPointName:
            row.cashPointId === null
              ? null
              : (cashPointNames.get(String(row.cashPointId)) ?? null),
          checkoutId: row.checkoutId === null ? null : String(row.checkoutId),
          reversalOfId: row.reversalOf === null ? null : String(row.reversalOf),
          reversed,
          isPostClose: row.postCloseOf !== null,
          note: row.note,
          createdByName: userNames.get(String(row.createdBy)) ?? "",
          canReverse: canReverse && !reversed && row.reversalOf === null,
        };
      });
    return { items, increase, decrease };
  }

  // ---- 寫 ----

  async create(
    operator: OperatorContext,
    input: CreateLotteryCustomerAdvanceAccountInput,
  ): Promise<LotteryCustomerAdvanceAccountModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.editCustomerAdvanceAccount,
    );
    const orgId = parseId(input.orgId);
    const values: AccountValues = {
      name: input.name.trim(),
      phone: trimmed(input.phone),
      status: "active",
      note: trimmed(input.note),
    };
    const errors = new FieldErrors();
    const visibleOrgId =
      orgId !== null && isOrgVisible(operator, orgId) ? orgId : null;
    checkValues(values, errors);
    if (visibleOrgId === null) {
      errors.add("orgId");
      throw validationError(
        "customer advance account input is invalid",
        errors.fields,
      );
    }
    errors.throwIfAny("customer advance account input is invalid");
    const created = await this.saving(() =>
      this.tx.withTransaction(async () => {
        const row = await this.ledger.createAccount(operator, {
          ...values,
          orgId: visibleOrgId,
        });
        await this.audit.record(operator, {
          action: ACCOUNTS_AUDIT.customerAccountCreate,
          targetType: ACCOUNTS_AUDIT.customerAccountTarget,
          targetId: row._id,
          after: { ...values, orgId: String(row.orgId) },
        });
        return row;
      }),
    );
    return firstOf(await this.toModels(operator, grant, [created]));
  }

  async update(
    operator: OperatorContext,
    input: UpdateLotteryCustomerAdvanceAccountInput,
  ): Promise<LotteryCustomerAdvanceAccountModel> {
    const grant = await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.editCustomerAdvanceAccount,
    );
    const current = await this.ledger.mustFindAccount(operator, input.id);
    const before: AccountValues = {
      name: current.name,
      phone: current.phone,
      status: current.status,
      note: current.note,
    };
    const next: AccountValues = {
      name: input.name?.trim() ?? before.name,
      phone: input.phone === undefined ? before.phone : trimmed(input.phone),
      status:
        (input.status as CustomerAdvanceAccountStatus | null) ?? before.status,
      note: input.note === undefined ? before.note : trimmed(input.note),
    };
    const errors = new FieldErrors();
    checkValues(next, errors);
    errors.throwIfAny("customer advance account input is invalid");
    const changed = (Object.keys(next) as (keyof AccountValues)[]).filter(
      (key) => next[key] !== before[key],
    );
    if (changed.length === 0) {
      return firstOf(await this.toModels(operator, grant, [current]));
    }
    const set: Record<string, unknown> = {};
    const auditBefore: Record<string, unknown> = {};
    for (const key of changed) {
      set[key] = next[key];
      auditBefore[key] = before[key];
    }
    const updated = await this.saving(() =>
      this.tx.withTransaction(async () => {
        const row = await this.ledger.updateAccount(operator, current._id, set);
        if (!row) {
          throw notFoundError(
            `customer advance account not found: ${input.id}`,
          );
        }
        await this.audit.record(operator, {
          action: ACCOUNTS_AUDIT.customerAccountEdit,
          targetType: ACCOUNTS_AUDIT.customerAccountTarget,
          targetId: row._id,
          before: auditBefore,
          after: set,
        });
        return row;
      }),
    );
    return firstOf(await this.toModels(operator, grant, [updated]));
  }

  /** 刪除(軟刪除):沒有任何交易才可以;有交易 → `CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS`。 */
  async delete(operator: OperatorContext, id: string): Promise<string> {
    await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.editCustomerAdvanceAccount,
    );
    const current = await this.ledger.mustFindAccount(operator, id);
    const balances = await this.ledger.balancesOf(operator, [current._id]);
    if ((balances.get(String(current._id))?.count ?? 0) > 0) {
      throw validationError(
        "customer advance account has transactions: deactivate it instead",
        ["id"],
        ACCOUNTS_REASONS.customerAdvanceHasTransactions,
      );
    }
    await this.tx.withTransaction(async () => {
      const deleted = await this.ledger.deleteAccount(operator, current._id);
      if (!deleted) {
        throw notFoundError(`customer advance account not found: ${id}`);
      }
      await this.audit.record(operator, {
        action: ACCOUNTS_AUDIT.customerAccountDelete,
        targetType: ACCOUNTS_AUDIT.customerAccountTarget,
        targetId: current._id,
        before: { name: current.name, orgId: String(current.orgId) },
      });
    });
    return String(current._id);
  }

  /**
   * 沖正一筆交易(C2:帳戶管理唯一能做的寫入):寫一筆同類型、同金額、`reversalOf` 指向原交易的交易。
   * 看板的收回 / 支付 → 同一個交易沖正那筆現金流水;那一班已送出交班 → 兩筆都記 `postCloseOf` = 那一班(C3)。
   */
  async reverse(
    operator: OperatorContext,
    input: ReverseLotteryCustomerAdvanceInput,
  ): Promise<LotteryCustomerAdvanceTransactionModel> {
    await this.access.assert(
      operator,
      ACCOUNTS_PERMISSIONS.reverseCustomerAdvance,
    );
    const reason = trimmed(input.reason);
    if (reason === null || reason.length > REVERSE_REASON_LIMIT) {
      throw validationError("reason is required", ["reason"]);
    }
    const id = parseId(input.id);
    const original =
      id === null ? null : await this.transactions.findById(operator, id);
    if (!original) {
      throw notFoundError(
        `customer advance transaction not found: ${input.id}`,
      );
    }
    if (original.reversalOf !== null) {
      throw validationError(
        "a reversal cannot be reversed",
        ["id"],
        ACCOUNTS_REASONS.alreadyReversed,
      );
    }
    const account = await this.ledger.mustFindAccount(
      operator,
      String(original.accountId),
    );
    const shift =
      original.shiftId === null
        ? null
        : await this.shifts.findById(operator, original.shiftId);
    const postCloseOf =
      shift !== null && shift.closedAt !== null ? shift._id : null;
    const reversal = await this.tx.withTransaction(async (session) => {
      const movement =
        original.cashMovementId === null
          ? null
          : await this.cashLedger.reverseCashMovement(
              session,
              original.cashMovementId,
              { operator, note: reason, postCloseOf },
            );
      let row: CustomerAdvanceTransactionRecord;
      try {
        row = await this.ledger.recordReversal(session, {
          operator,
          original,
          cashMovementId: movement?._id ?? null,
          postCloseOf,
          note: reason,
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw validationError(
            "already reversed",
            ["id"],
            ACCOUNTS_REASONS.alreadyReversed,
          );
        }
        throw error;
      }
      await this.audit.record(operator, {
        action: ACCOUNTS_AUDIT.customerTransactionReverse,
        targetType: ACCOUNTS_AUDIT.customerTransactionTarget,
        targetId: row._id,
        after: {
          reversalOf: String(original._id),
          type: original.type,
          amount: original.amount,
          reason,
        },
      });
      return row;
    });
    if (original.cashMovementId !== null) {
      await publishStoreBoard(this.realtime, account.tenantId, account.orgId);
    }
    const payload = await this.transactionsOf(operator, {
      accountId: String(account._id),
    });
    return firstOf(
      payload.items.filter((item) => item.id === String(reversal._id)),
    );
  }

  // ---- 內部 ----

  private accountsOf(
    operator: OperatorContext,
    filter: Record<string, unknown>,
  ): Promise<CustomerAdvanceAccountRecord[]> {
    return this.ledger.findAccounts(operator, filter);
  }

  /** 寫入撞到唯一索引(同一家分店同名客戶)。 */
  private async saving<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw validationError(
          "customer advance account duplicated",
          ["name"],
          ACCOUNTS_REASONS.customerAdvanceDuplicate,
        );
      }
      throw error;
    }
  }

  private async toModels(
    operator: OperatorContext,
    grant: AccountsGrant,
    rows: readonly CustomerAdvanceAccountRecord[],
  ): Promise<LotteryCustomerAdvanceAccountModel[]> {
    const ids = rows.map((row) => row._id);
    const balances = await this.ledger.balancesOf(operator, ids);
    const latest = await this.ledger.latestOf(operator, ids);
    const orgNames = await this.names.orgNames(
      operator,
      rows[0]?.tenantId ?? null,
      rows.map((row) => row.orgId),
    );
    const canEditAny = grant.has(
      ACCOUNTS_PERMISSIONS.editCustomerAdvanceAccount,
    );
    const canReverse = grant.has(ACCOUNTS_PERMISSIONS.reverseCustomerAdvance);
    return rows.map((row) => {
      const stats = balances.get(String(row._id)) ?? { balance: 0, count: 0 };
      const last = latest.get(String(row._id)) ?? null;
      const canEdit = canEditAny && isOrgVisible(operator, row.orgId);
      return {
        id: String(row._id),
        org: {
          id: String(row.orgId),
          name: orgNames.get(String(row.orgId)) ?? "",
        },
        name: row.name,
        phone: row.phone,
        status: row.status,
        note: row.note,
        balance: stats.balance,
        hasTransactions: stats.count > 0,
        latest:
          last === null
            ? null
            : {
                occurredAt: last.occurredAt,
                type: last.type,
                amount: last.amount,
                isReversal: last.reversalOf !== null,
              },
        createdAt: row.createdAt,
        abilities: {
          canEdit,
          canDelete: canEdit && stats.count === 0,
          canReverse,
        },
      };
    });
  }
}
