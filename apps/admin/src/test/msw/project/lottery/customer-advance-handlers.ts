import { HttpResponse } from "msw";

import { STORE_PERMISSIONS } from "@repo/domain/project/lottery";
import {
  type CustomerAdvanceType,
  ACCOUNTS_PERMISSIONS as PERMISSIONS,
  customerAdvanceEffectOf,
} from "@repo/domain/project/lottery-accounts";
import type {
  CreateLotteryCustomerAdvanceAccountMutationVariables,
  LotteryCustomerAdvanceAccountFieldsFragment,
  LotteryCustomerAdvanceAccountOptionsQueryVariables,
  LotteryCustomerAdvanceAccountQueryVariables,
  LotteryCustomerAdvanceTransactionFieldsFragment,
  LotteryCustomerAdvanceTransactionsQueryVariables,
  ReverseLotteryCustomerAdvanceMutationVariables,
  UpdateLotteryCustomerAdvanceAccountMutationVariables,
} from "@repo/graphql";

import { graphqlError } from "../../auth-handlers";
import { api, type server } from "../../server";
import { masterDataOrgs } from "./master-data-fixtures";

/** 交易夾具(`effect`、`balanceAfter` 由 world 依時間重算)。 */
export const customerAdvanceTransaction = (
  overrides: Partial<LotteryCustomerAdvanceTransactionFieldsFragment> &
    Pick<LotteryCustomerAdvanceTransactionFieldsFragment, "id"> & {
      accountId?: string;
    },
): LotteryCustomerAdvanceTransactionFieldsFragment & { accountId: string } => ({
  __typename: "LotteryCustomerAdvanceTransaction",
  occurredAt: "2026-11-02T04:00:00.000Z",
  type: "advance",
  source: "checkout",
  amount: 1000,
  effect: 0,
  balanceAfter: 0,
  cashPointName: "櫃台",
  checkoutId: "ck-1",
  reversalOfId: null,
  reversed: false,
  isPostClose: false,
  note: null,
  createdByName: "王店長",
  canReverse: false,
  accountId: "ca-1",
  ...overrides,
});

export const customerAdvanceAccount = (
  overrides: Partial<LotteryCustomerAdvanceAccountFieldsFragment> &
    Pick<LotteryCustomerAdvanceAccountFieldsFragment, "id" | "name">,
): LotteryCustomerAdvanceAccountFieldsFragment => ({
  __typename: "LotteryCustomerAdvanceAccount",
  org: { __typename: "LotteryAccountsRef", ...masterDataOrgs.storeA },
  phone: null,
  status: "active",
  note: null,
  balance: 0,
  hasTransactions: false,
  latest: null,
  createdAt: "2026-11-01T00:00:00.000Z",
  abilities: {
    __typename: "LotteryCustomerAdvanceAccountAbilities",
    canEdit: false,
    canDelete: false,
    canReverse: false,
  },
  ...overrides,
});

/** 預設場景:陳先生 客戶欠店 1,000(交班代墊);王小姐 店欠客戶 1,500(應付客戶 2,000、看板支付 500)。 */
export const sampleCustomerAdvances = () => ({
  accounts: [
    customerAdvanceAccount({ id: "ca-1", name: "陳先生", phone: "0912" }),
    customerAdvanceAccount({ id: "ca-2", name: "王小姐" }),
  ],
  transactions: [
    customerAdvanceTransaction({ id: "cat-1", accountId: "ca-1" }),
    customerAdvanceTransaction({
      id: "cat-2",
      accountId: "ca-2",
      type: "payable",
      amount: 2000,
      occurredAt: "2026-11-03T04:00:00.000Z",
    }),
    customerAdvanceTransaction({
      id: "cat-3",
      accountId: "ca-2",
      type: "payout",
      source: "board",
      amount: 500,
      checkoutId: null,
      occurredAt: "2026-11-04T04:00:00.000Z",
    }),
  ],
});

type Tx = ReturnType<typeof customerAdvanceTransaction>;

const effectOf = (row: Tx) =>
  customerAdvanceEffectOf({
    type: row.type as CustomerAdvanceType,
    amount: row.amount,
    reversalOf: row.reversalOfId,
  });

/** 回應不帶 `accountId`(fragment 沒有這個欄位)。 */
const withoutAccountId = (
  row: Tx,
): LotteryCustomerAdvanceTransactionFieldsFragment => {
  const fields: Partial<Tx> = { ...row };
  delete fields.accountId;
  return fields as LotteryCustomerAdvanceTransactionFieldsFragment;
};

export interface CustomerAdvanceWorldOptions {
  accounts?: LotteryCustomerAdvanceAccountFieldsFragment[];
  transactions?: Tx[];
  permissions: readonly string[];
  /** 帳戶選單(`LotteryCustomerAdvanceAccountOptions`);mock 模式由店面的假 api 回,這裡不放 */
  withOptions?: boolean;
}

/**
 * 客戶代墊款的假 api(規則照 `docs/modules/project/accounts.md`「客戶代墊款」):餘額、最近一筆、
 * `abilities` 由這裡依交易與權限算好;沖正寫一筆相反的交易(同類型、`reversalOfId`),同一筆沖兩次 → `ALREADY_REVERSED`。
 */
export const customerAdvanceWorld = ({
  accounts = sampleCustomerAdvances().accounts,
  transactions = sampleCustomerAdvances().transactions,
  permissions,
  withOptions = true,
}: CustomerAdvanceWorldOptions) => {
  const has = (key: string) => permissions.includes(key);
  let accountState = accounts;
  let txState = transactions;
  const inputs = {
    create:
      [] as CreateLotteryCustomerAdvanceAccountMutationVariables["input"][],
    update:
      [] as UpdateLotteryCustomerAdvanceAccountMutationVariables["input"][],
    reverse: [] as ReverseLotteryCustomerAdvanceMutationVariables["input"][],
  };
  const txOf = (accountId: string) =>
    txState
      .filter((row) => row.accountId === accountId)
      .toSorted((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const withComputed = (
    row: LotteryCustomerAdvanceAccountFieldsFragment,
  ): LotteryCustomerAdvanceAccountFieldsFragment => {
    const rows = txOf(row.id);
    const last = rows.at(-1);
    const canEdit = has(PERMISSIONS.editCustomerAdvanceAccount);
    return {
      ...row,
      balance: rows.reduce((total, tx) => total + effectOf(tx), 0),
      hasTransactions: rows.length > 0,
      latest:
        last === undefined
          ? null
          : {
              __typename: "LotteryCustomerAdvanceLatest",
              occurredAt: last.occurredAt,
              type: last.type,
              amount: last.amount,
              isReversal: last.reversalOfId != null,
            },
      abilities: {
        __typename: "LotteryCustomerAdvanceAccountAbilities",
        canEdit,
        canDelete: canEdit && rows.length === 0,
        canReverse: has(PERMISSIONS.reverseCustomerAdvance),
      },
    };
  };
  const forbidden = () =>
    has(PERMISSIONS.viewCustomerAdvances) ? null : graphqlError("FORBIDDEN");

  const handlers: Parameters<typeof server.use> = [
    api.query("LotteryCustomerAdvanceAccounts", () => {
      const denied = forbidden();
      if (denied) return denied;
      return HttpResponse.json({
        data: {
          lotteryCustomerAdvanceAccounts: {
            items: accountState.map((row) => withComputed(row)),
          },
        },
      });
    }),
    api.query("LotteryCustomerAdvanceAccount", ({ variables }) => {
      const { id } = variables as LotteryCustomerAdvanceAccountQueryVariables;
      const item = accountState.find((row) => row.id === id);
      return item === undefined
        ? graphqlError("NOT_FOUND")
        : HttpResponse.json({
            data: {
              lotteryCustomerAdvanceAccount: { item: withComputed(item) },
            },
          });
    }),
    api.query("LotteryCustomerAdvanceTransactions", ({ variables }) => {
      const { input } =
        variables as LotteryCustomerAdvanceTransactionsQueryVariables;
      let running = 0;
      const all = txOf(input.accountId).map((row) => {
        const effect = effectOf(row);
        running += effect;
        return {
          ...withoutAccountId(row),
          effect,
          balanceAfter: running,
          reversed: txState.some((tx) => tx.reversalOfId === row.id),
          canReverse:
            has(PERMISSIONS.reverseCustomerAdvance) &&
            row.reversalOfId == null &&
            !txState.some((tx) => tx.reversalOfId === row.id),
        };
      });
      const items = all
        .filter((row) => !input.type || row.type === input.type)
        .toReversed();
      return HttpResponse.json({
        data: {
          lotteryCustomerAdvanceTransactions: {
            items,
            increase: items
              .filter((row) => row.effect > 0)
              .reduce((total, row) => total + row.effect, 0),
            decrease: items
              .filter((row) => row.effect < 0)
              .reduce((total, row) => total - row.effect, 0),
          },
        },
      });
    }),
    api.mutation("CreateLotteryCustomerAdvanceAccount", ({ variables }) => {
      const { input } =
        variables as CreateLotteryCustomerAdvanceAccountMutationVariables;
      inputs.create.push(input);
      if (
        accountState.some(
          (row) => row.org.id === input.orgId && row.name === input.name,
        )
      ) {
        return graphqlError(
          "VALIDATION_FAILED",
          "CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE",
          { reason: "CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE", fields: ["name"] },
        );
      }
      const item = customerAdvanceAccount({
        id: `ca-new-${String(accountState.length)}`,
        name: input.name,
        phone: input.phone ?? null,
        note: input.note ?? null,
        org: {
          __typename: "LotteryAccountsRef",
          id: input.orgId,
          name:
            Object.values(masterDataOrgs).find((org) => org.id === input.orgId)
              ?.name ?? "",
        },
      });
      accountState = [...accountState, item];
      return HttpResponse.json({
        data: {
          createLotteryCustomerAdvanceAccount: { item: withComputed(item) },
        },
      });
    }),
    api.mutation("UpdateLotteryCustomerAdvanceAccount", ({ variables }) => {
      const { input } =
        variables as UpdateLotteryCustomerAdvanceAccountMutationVariables;
      inputs.update.push(input);
      accountState = accountState.map((row) =>
        row.id === input.id
          ? {
              ...row,
              ...(input.name == null ? {} : { name: input.name }),
              ...(input.status == null ? {} : { status: input.status }),
              ...(input.phone === undefined
                ? {}
                : { phone: input.phone === "" ? null : input.phone }),
              ...(input.note === undefined
                ? {}
                : { note: input.note === "" ? null : input.note }),
            }
          : row,
      );
      const item = accountState.find((row) => row.id === input.id);
      return item === undefined
        ? graphqlError("NOT_FOUND")
        : HttpResponse.json({
            data: {
              updateLotteryCustomerAdvanceAccount: {
                item: withComputed(item),
              },
            },
          });
    }),
    api.mutation("DeleteLotteryCustomerAdvanceAccount", ({ variables }) => {
      const { id } = variables as { id: string };
      if (txOf(id).length > 0) {
        return graphqlError(
          "VALIDATION_FAILED",
          "CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS",
          { reason: "CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS", fields: [] },
        );
      }
      accountState = accountState.filter((row) => row.id !== id);
      return HttpResponse.json({
        data: { deleteLotteryCustomerAdvanceAccount: { id } },
      });
    }),
    api.mutation("ReverseLotteryCustomerAdvance", ({ variables }) => {
      const { input } =
        variables as ReverseLotteryCustomerAdvanceMutationVariables;
      inputs.reverse.push(input);
      const original = txState.find((row) => row.id === input.id);
      if (original === undefined) {
        return graphqlError("NOT_FOUND");
      }
      if (txState.some((row) => row.reversalOfId === original.id)) {
        return graphqlError("VALIDATION_FAILED", "ALREADY_REVERSED", {
          reason: "ALREADY_REVERSED",
          fields: ["id"],
        });
      }
      const reversal = customerAdvanceTransaction({
        ...original,
        id: `${original.id}-r`,
        occurredAt: "2026-11-20T04:00:00.000Z",
        reversalOfId: original.id,
        note: input.reason,
      });
      txState = [...txState, reversal];
      return HttpResponse.json({
        data: {
          reverseLotteryCustomerAdvance: { item: withoutAccountId(reversal) },
        },
      });
    }),
  ];
  if (withOptions) {
    handlers.push(
      api.query("LotteryCustomerAdvanceAccountOptions", ({ variables }) => {
        const { orgId } =
          variables as LotteryCustomerAdvanceAccountOptionsQueryVariables;
        if (
          !has(STORE_PERMISSIONS.customerCash) &&
          !has(STORE_PERMISSIONS.checkout) &&
          !has(PERMISSIONS.viewCustomerAdvances)
        ) {
          return graphqlError("FORBIDDEN");
        }
        return HttpResponse.json({
          data: {
            lotteryCustomerAdvanceAccountOptions: accountState
              .filter((row) => row.org.id === orgId && row.status === "active")
              .map((row) => withComputed(row))
              .map((row) => ({
                __typename: "LotteryCustomerAdvanceAccountOption",
                id: row.id,
                name: row.name,
                balance: row.balance,
              })),
          },
        });
      }),
    );
  }
  return { handlers, inputs };
};
