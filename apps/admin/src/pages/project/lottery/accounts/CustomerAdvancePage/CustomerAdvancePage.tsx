import { useState } from "react";
import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, formatTemporal } from "@repo/domain/form";
import { CUSTOMER_ADVANCE_TYPES } from "@repo/domain/project/lottery-accounts";
import {
  type LotteryCustomerAdvanceTransactionFieldsFragment,
  useLotteryCustomerAdvanceAccountQuery,
  useLotteryCustomerAdvanceTransactionsQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { CircularProgress } from "@repo/ui/circular-progress";
import { Stack } from "@repo/ui/stack";
import type { TableColumn } from "@repo/ui/table";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

import { useRouteTabHref } from "@/hooks/base/useRouteTabHref";
import { useRouteTabItemLabel } from "@/hooks/base/useRouteTabItemLabel";
import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import { useUrlState } from "@/hooks/base/useUrlState";
import {
  localDayInstantOf,
  localDayTextOf,
} from "@/lib/base/form-engine/local-day";
import type { ModulePageProps } from "@/lib/base/module-tree";
import { accountsErrorOf } from "@/lib/project/lottery/accounts-error";

import { AccountsList } from "../AccountsList/AccountsList";
import { TransactionFiltersBar } from "../BankAccountViewPage/TransactionFiltersBar";
import {
  periodFromOf,
  periodToOf,
  transactionsSchema,
} from "../BankAccountViewPage/transaction-period";
import { nextDayText } from "../CashLedgerTab/next-day";
import { BalanceSideTag } from "../CustomerAdvancesTab/CustomerAdvancesTab";
import { TRANSACTIONS_TABLE_MIN_WIDTH, moneyText } from "../accounts-config";
import { useAccountsAccess } from "../useAccountsAccess";
import {
  CustomerAdvanceSettingsCard,
  CustomerAdvanceStatusActions,
} from "./CustomerAdvanceSettings";
import { ReverseCustomerAdvanceDialog } from "./ReverseCustomerAdvanceDialog";

type Transaction = LotteryCustomerAdvanceTransactionFieldsFragment;

const StatCard = ({ label, value }: { label: string; value: string }) => (
  <Card sx={{ p: 2, flex: 1, minWidth: 0 }}>
    <Typography variant="caption" color="textSecondary">
      {label}
    </Typography>
    <Typography variant="h6" color="textPrimary">
      {value}
    </Typography>
  </Card>
);

/**
 * 客戶代墊款帳戶詳情(隱藏頁 `accounts.customer-advance-page`;專案規格 10.5、Figma AC-09):
 * 頂部列([← 返回列表] ……… [停用帳戶] [刪除帳戶])→ 標題卡(客戶 · 分店 + 狀態、電話)→
 * 餘額(+ 客戶欠店 / 店欠客戶)/ 期間增加 / 期間減少 → 期間與類型篩選 → 交易清單(餘額 = 客戶欠店為正,依時間累加;
 * [沖正] / 已沖正;交班後的沖正標「交班後」)→ 帳戶設定。帳戶管理不登記交易(C2):交易從交班結帳與看板來。
 */
export const CustomerAdvancePage = ({ routeParam }: ModulePageProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const access = useAccountsAccess();
  const navigate = useNavigate();
  const tabHref = useRouteTabHref();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const id = routeParam ?? "";
  const today = localDayTextOf(new Date(), timezone);
  const [filters, setFilters] = useUrlState("transactions", transactionsSchema);
  const { from: fromParam, to: toParam, type } = filters;
  const [reversing, setReversing] = useState<Transaction | null>(null);
  const from = periodFromOf(fromParam, today);
  const to = periodToOf(toParam, today);

  const query = useLotteryCustomerAdvanceAccountQuery(
    session.client,
    { id },
    { enabled: id !== "", retry: false },
  );
  const account = query.data?.lotteryCustomerAdvanceAccount.item ?? null;
  const transactions = useLotteryCustomerAdvanceTransactionsQuery(
    session.client,
    {
      input: {
        accountId: id,
        from: localDayInstantOf(from, timezone),
        to: localDayInstantOf(nextDayText(to), timezone),
        ...(type === "" ? {} : { type }),
      },
    },
    { enabled: account !== null },
  );
  useRouteTabItemLabel(account === null ? null : account.name, "view");

  if (query.isLoading) {
    return <CircularProgress aria-label={t("accountView.loading")} />;
  }
  if (account === null) {
    return (
      <Alert severity="error">
        {t(
          `errors.${query.error === null ? "NOT_FOUND" : accountsErrorOf(query.error).code}`,
        )}
      </Alert>
    );
  }

  const list = transactions.data?.lotteryCustomerAdvanceTransactions;
  const rows = list?.items ?? [];
  const typeOptions = CUSTOMER_ADVANCE_TYPES.map((value) => ({
    value,
    label: t(`customerAdvances.types.${value}`),
  }));
  const columns: TableColumn<Transaction>[] = [
    {
      key: "occurredAt",
      header: t("accountView.columns.occurredAt"),
      render: (row) =>
        formatTemporal(row.occurredAt, { type: "monthDayTime", timezone }),
    },
    {
      key: "type",
      header: t("accountView.columns.type"),
      render: (row) =>
        [
          t(`customerAdvances.types.${row.type}`),
          row.reversalOfId == null ? null : t("customerAdvances.reversal"),
          row.isPostClose ? t("customerAdvances.view.postClose") : null,
        ]
          .filter(Boolean)
          .join(" · "),
    },
    {
      key: "source",
      header: t("customerAdvances.view.columns.source"),
      render: (row) =>
        [t(`customerAdvances.sources.${row.source}`), row.cashPointName ?? null]
          .filter(Boolean)
          .join(" · "),
    },
    {
      key: "note",
      header: t("customerAdvances.view.columns.note"),
      render: (row) => row.note ?? "—",
    },
    {
      key: "increase",
      header: t("customerAdvances.view.columns.increase"),
      align: "right",
      render: (row) => (row.effect > 0 ? moneyText(row.effect) : ""),
    },
    {
      key: "decrease",
      header: t("customerAdvances.view.columns.decrease"),
      align: "right",
      render: (row) => (row.effect < 0 ? moneyText(-row.effect) : ""),
    },
    {
      key: "balanceAfter",
      header: t("accountView.columns.balanceAfter"),
      align: "right",
      render: (row) => moneyText(row.balanceAfter),
    },
    {
      key: "createdBy",
      header: t("customerAdvances.view.columns.createdBy"),
      render: (row) => row.createdByName,
    },
    {
      key: "actions",
      header: "",
      width: 96,
      render: (row) => {
        if (row.reversed) {
          return (
            <Typography variant="caption" color="textSecondary">
              {t("accountView.reversed")}
            </Typography>
          );
        }
        return row.canReverse ? (
          <Button
            variant="text"
            size="small"
            color="error"
            onClick={() => {
              setReversing(row);
            }}
          >
            {t("accountView.reverse")}
          </Button>
        ) : null;
      },
    },
  ];

  return (
    <Stack
      spacing={2}
      sx={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        "& > *": { flexShrink: 0 },
      }}
    >
      {/* 檢視頁的頂部列(REACT-16):左 [← 返回列表],右 停用 / 刪除(error) */}
      <Stack
        direction="row"
        sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}
      >
        <Button
          variant="text"
          size="small"
          onClick={() => {
            if (access.listRoute !== null) {
              void navigate(tabHref(access.listRoute));
            }
          }}
        >
          {t("accountView.backToList")}
        </Button>
        <Box sx={{ flex: 1 }} />
        {account.abilities.canEdit && (
          <CustomerAdvanceStatusActions
            account={account}
            listRoute={access.listRoute}
            viewRoute={access.customerAdvanceRoute}
          />
        )}
      </Stack>
      <Card sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Stack spacing={1} sx={{ minWidth: 0 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: "center", flexWrap: "wrap" }}
          >
            <Typography variant="h6">
              {[account.name, account.org.name].join(" · ")}
            </Typography>
            <Tag
              tone={account.status === "active" ? "success" : "grey"}
              label={t(
                `status.${account.status === "active" ? "active" : "inactive"}`,
              )}
            />
          </Stack>
          <Typography variant="body2" color="textSecondary">
            {account.phone == null
              ? t("customerAdvances.view.phoneNone")
              : t("customerAdvances.view.phone", { phone: account.phone })}
          </Typography>
        </Stack>
      </Card>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <Card sx={{ p: 2, flex: 1, minWidth: 0 }}>
          <Typography variant="caption" color="textSecondary">
            {t("accountView.balance")}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Typography variant="h6" color="textPrimary">
              {moneyText(account.balance)}
            </Typography>
            <BalanceSideTag balance={account.balance} />
          </Stack>
        </Card>
        <StatCard
          label={t("customerAdvances.view.periodIncrease")}
          value={`+ ${moneyText(list?.increase ?? 0)}`}
        />
        <StatCard
          label={t("customerAdvances.view.periodDecrease")}
          value={`− ${moneyText(list?.decrease ?? 0)}`}
        />
      </Stack>
      <Card sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Stack spacing={2}>
          <TransactionFiltersBar
            value={filters}
            today={today}
            types={typeOptions}
            onChange={setFilters}
          />
          <AccountsList
            aria-label={t("customerAdvances.view.listAria")}
            card={{ title: ["occurredAt", "type"], actions: "actions" }}
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            isLoading={transactions.isLoading}
            emptyMessage={t("accountView.empty")}
            minWidth={TRANSACTIONS_TABLE_MIN_WIDTH}
          />
          <Typography variant="caption" color="textSecondary">
            {t("customerAdvances.view.balanceHint")}
          </Typography>
        </Stack>
      </Card>
      {account.abilities.canEdit && (
        <CustomerAdvanceSettingsCard
          key={`${account.id}:${account.name}:${account.phone ?? ""}:${account.note ?? ""}`}
          account={account}
        />
      )}
      {reversing !== null && (
        <ReverseCustomerAdvanceDialog
          transaction={reversing}
          onClose={() => {
            setReversing(null);
          }}
        />
      )}
    </Stack>
  );
};
