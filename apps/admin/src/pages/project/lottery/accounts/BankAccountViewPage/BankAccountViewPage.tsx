import { useState } from "react";
import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, formatTemporal } from "@repo/domain/form";
import { UNREDEEMED_PRIZE_REF_TYPE } from "@repo/domain/project/lottery-accounts";
import {
  type LotteryBankTransactionFieldsFragment,
  useLotteryBankAccountQuery,
  useLotteryBankTransactionsQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { CircularProgress } from "@repo/ui/circular-progress";
import { Link } from "@repo/ui/link";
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
import { usageText } from "../BankAccountsTab/usage-text";
import { nextDayText } from "../CashLedgerTab/next-day";
import { prizeUrlOf } from "../UnredeemedPrizesTab/unredeemed-prize-url";
import { TRANSACTIONS_TABLE_MIN_WIDTH, moneyText } from "../accounts-config";
import { useAccountsAccess } from "../useAccountsAccess";
import { AccountSettingsCard } from "./AccountSettingsCard";
import { AccountStatusActions } from "./AccountStatusActions";
import { RecordTransactionDialog } from "./RecordTransactionDialog";
import { ReverseTransactionDialog } from "./ReverseTransactionDialog";
import { TransactionFiltersBar } from "./TransactionFiltersBar";
import { UsageOrgsDialog } from "./UsageOrgsDialog";
import {
  periodFromOf,
  periodToOf,
  transactionsSchema,
} from "./transaction-period";

type Transaction = LotteryBankTransactionFieldsFragment;

const StatCard = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "warning";
}) => (
  <Card sx={{ p: 2, flex: 1, minWidth: 0 }}>
    <Typography variant="caption" color="textSecondary">
      {label}
    </Typography>
    <Typography
      variant="h6"
      color={tone === "warning" ? "warning" : "textPrimary"}
    >
      {value}
    </Typography>
  </Card>
);

/**
 * 銀行帳戶詳情(隱藏頁 `accounts.view-page`;Figma AC-02 93:400):
 * 頂部列([← 返回列表] ……… [設定使用組織] [停用帳戶] [刪除帳戶] [登記交易],REACT-16)→
 * 標題卡(戶名 · 銀行 分行 末 5 碼 + 狀態、使用組織)→ 餘額 / 期間收 / 期間支 →
 * 期間與類型篩選 → 交易清單(每列餘額依時間累加;[沖正] / 已沖正)→ 帳戶設定(要 `abilities.canEdit`,只有 [儲存])。
 */
export const BankAccountViewPage = ({ routeParam }: ModulePageProps) => {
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
  const [dialog, setDialog] = useState<"record" | "usage" | null>(null);
  const [reversing, setReversing] = useState<Transaction | null>(null);
  const from = periodFromOf(fromParam, today);
  const to = periodToOf(toParam, today);

  const query = useLotteryBankAccountQuery(
    session.client,
    { id },
    { enabled: id !== "", retry: false },
  );
  const account = query.data?.lotteryBankAccount.item ?? null;
  const transactions = useLotteryBankTransactionsQuery(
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
  useRouteTabItemLabel(account === null ? null : account.label, "view");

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

  const list = transactions.data?.lotteryBankTransactions;
  const rows = list?.items ?? [];
  const usage = usageText(account, t);
  const reversalOfText = (at: string) =>
    t("accountView.reversalOf", {
      date: formatTemporal(at, { type: "monthDay", timezone }),
    });
  /** 摘要;來源是銀未兌(登記的扣款、[已領獎] 的入帳)時連到銀未兌分頁並打開那一筆。 */
  const summaryOf = (row: Transaction) => {
    const text = row.summary ?? row.note ?? "—";
    const listRoute = access.listRoute;
    if (
      row.refType !== UNREDEEMED_PRIZE_REF_TYPE ||
      row.refId == null ||
      listRoute === null ||
      !access.canViewUnredeemedPrizes
    ) {
      return <>{text}</>;
    }
    const href = prizeUrlOf(listRoute, row.refId);
    return (
      <Link
        href={href}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          void navigate(href);
        }}
      >
        {text}
      </Link>
    );
  };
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
          t(`transactionTypes.${row.type}`),
          row.reversalOf ? t("accountView.reversal") : null,
          // 沖正沒有班:標原交易的日期
          row.reversalOfAt == null ? null : reversalOfText(row.reversalOfAt),
        ]
          .filter(Boolean)
          .join(" · "),
    },
    {
      key: "summary",
      header: t("accountView.columns.summary"),
      render: (row) => summaryOf(row),
    },
    {
      key: "branch",
      header: t("accountView.columns.branch"),
      render: (row) => row.branch?.name ?? "—",
    },
    {
      key: "in",
      header: t("accountView.columns.in"),
      align: "right",
      render: (row) => (row.direction === "in" ? moneyText(row.amount) : ""),
    },
    {
      key: "out",
      header: t("accountView.columns.out"),
      align: "right",
      render: (row) => (row.direction === "out" ? moneyText(row.amount) : ""),
    },
    {
      key: "balanceAfter",
      header: t("accountView.columns.balanceAfter"),
      align: "right",
      render: (row) => (
        <Typography
          variant="body2"
          color={row.balanceAfter < 0 ? "warning" : "textPrimary"}
        >
          {moneyText(row.balanceAfter)}
        </Typography>
      ),
    },
    {
      key: "actions",
      header: "",
      width: 96,
      render: (row) => {
        if (row.reversedById) {
          return (
            <Typography variant="caption" color="textSecondary">
              {t("accountView.reversed")}
            </Typography>
          );
        }
        return row.abilities.canReverse ? (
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
      {/* 檢視頁的頂部列(REACT-16):左 [← 返回列表],右 次要 → 停用 / 刪除(error)→ 主要 [登記交易] */}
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
          <Button
            variant="outlined"
            onClick={() => {
              setDialog("usage");
            }}
          >
            {t("accountView.setUsage")}
          </Button>
        )}
        {account.abilities.canEdit && (
          <AccountStatusActions
            account={account}
            listRoute={access.listRoute}
            viewRoute={access.viewRoute}
          />
        )}
        {account.abilities.canRecordTransaction && (
          <Button
            onClick={() => {
              setDialog("record");
            }}
          >
            {t("accountView.record")}
          </Button>
        )}
      </Stack>
      <Card sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Stack spacing={2}>
          <Stack spacing={1} sx={{ minWidth: 0 }}>
            <Stack
              direction="row"
              spacing={1}
              sx={{ alignItems: "center", flexWrap: "wrap" }}
            >
              <Typography variant="h6">
                {[
                  account.accountName,
                  [account.bankCode, account.branchName]
                    .filter(Boolean)
                    .join(" "),
                  t("bankAccounts.accountNoTail", {
                    tail: account.accountNo.slice(-5),
                  }),
                ].join(" · ")}
              </Typography>
              <Tag
                tone={account.status === "active" ? "success" : "grey"}
                label={t(
                  `status.${account.status === "active" ? "active" : "inactive"}`,
                )}
              />
            </Stack>
            <Typography variant="body2" color="textSecondary">
              {usage === ""
                ? t("accountView.usageNone")
                : t("accountView.usage", { names: usage })}
            </Typography>
          </Stack>
        </Stack>
      </Card>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <StatCard
          label={t("accountView.balance")}
          value={moneyText(account.balance)}
          {...(account.balance < 0 ? { tone: "warning" as const } : {})}
        />
        <StatCard
          label={t("accountView.periodIn")}
          value={`+ ${moneyText(list?.totalIn ?? 0)}`}
        />
        <StatCard
          label={t("accountView.periodOut")}
          value={`− ${moneyText(list?.totalOut ?? 0)}`}
        />
      </Stack>
      <Card sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
        <Stack spacing={2}>
          <TransactionFiltersBar
            value={filters}
            today={today}
            onChange={setFilters}
          />
          <AccountsList
            aria-label={t("accountView.listAria")}
            card={{ title: ["occurredAt", "type"], actions: "actions" }}
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            isLoading={transactions.isLoading}
            emptyMessage={t("accountView.empty")}
            minWidth={TRANSACTIONS_TABLE_MIN_WIDTH}
          />
        </Stack>
      </Card>
      {account.abilities.canEdit && (
        <AccountSettingsCard key={account.updatedAt} account={account} />
      )}
      {dialog === "record" && (
        <RecordTransactionDialog
          account={account}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === "usage" && (
        <UsageOrgsDialog
          account={account}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {reversing !== null && (
        <ReverseTransactionDialog
          transaction={reversing}
          onClose={() => {
            setReversing(null);
          }}
        />
      )}
    </Stack>
  );
};
