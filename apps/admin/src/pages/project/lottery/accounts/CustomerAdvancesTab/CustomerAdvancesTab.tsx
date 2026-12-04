import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, formatTemporal } from "@repo/domain/form";
import { customerAdvanceBalanceSideOf } from "@repo/domain/project/lottery-accounts";
import {
  type LotteryCustomerAdvanceAccountFieldsFragment,
  useLotteryCustomerAdvanceAccountsQuery,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Stack } from "@repo/ui/stack";
import type { TableColumn } from "@repo/ui/table";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";

import { AccountsList } from "../AccountsList/AccountsList";
import { BANK_ACCOUNTS_TABLE_MIN_WIDTH, moneyText } from "../accounts-config";
import { useAccountsAccess } from "../useAccountsAccess";
import { CustomerAdvanceAccountDialog } from "./CustomerAdvanceAccountDialog";

type Account = LotteryCustomerAdvanceAccountFieldsFragment;

export interface CustomerAdvancesTabProps {
  /** 右上 [+ 新增客戶帳戶] 按下後由頁面打開 */
  isCreating: boolean;
  onCloseCreate: () => void;
}

/** 餘額旁的標籤:客戶欠店(警告色)/ 店欠客戶(錯誤色)/ 結清(—)。 */
export const BalanceSideTag = ({ balance }: { balance: number }) => {
  const t = useTranslations("admin.lotteryAccounts");
  const side = customerAdvanceBalanceSideOf(balance);
  if (side === "settled") {
    return <Typography variant="body2">—</Typography>;
  }
  return (
    <Tag
      tone={side === "customer_owes" ? "warning" : "error"}
      label={t(`customerAdvances.sides.${side}`)}
    />
  );
};

/**
 * 客戶代墊款分頁(專案規格 10.5;Figma AC-08):客戶(帳戶名)、分店、餘額(+ 客戶欠店 / 店欠客戶標籤)、
 * 最近一筆、狀態;點列進帳戶詳情(AC-09)。帳戶歸屬一家分店(C1):分店看自己的、總部看全部。
 */
export const CustomerAdvancesTab = ({
  isCreating,
  onCloseCreate,
}: CustomerAdvancesTabProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const navigate = useNavigate();
  const access = useAccountsAccess();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const query = useLotteryCustomerAdvanceAccountsQuery(session.client, {
    input: {},
  });
  const rows = query.data?.lotteryCustomerAdvanceAccounts.items ?? [];

  const columns: TableColumn<Account>[] = [
    {
      key: "name",
      header: t("customerAdvances.columns.name"),
      isEmphasized: true,
      render: (row) => row.name,
    },
    {
      key: "org",
      header: t("customerAdvances.columns.org"),
      render: (row) => row.org.name,
    },
    {
      key: "balance",
      header: t("customerAdvances.columns.balance"),
      align: "right",
      render: (row) => (
        <Stack
          direction="row"
          spacing={1}
          sx={{ justifyContent: "flex-end", alignItems: "center" }}
        >
          <Typography variant="body2">{moneyText(row.balance)}</Typography>
          <BalanceSideTag balance={row.balance} />
        </Stack>
      ),
    },
    {
      key: "latest",
      header: t("customerAdvances.columns.latest"),
      render: (row) =>
        row.latest == null
          ? "—"
          : [
              formatTemporal(row.latest.occurredAt, {
                type: "monthDay",
                timezone,
              }),
              t(`customerAdvances.types.${row.latest.type}`),
              row.latest.isReversal ? t("customerAdvances.reversal") : null,
              moneyText(row.latest.amount),
            ]
              .filter(Boolean)
              .join(" "),
    },
    {
      key: "status",
      header: t("bankAccounts.columns.status"),
      width: 96,
      render: (row) => (
        <Tag
          tone={row.status === "active" ? "success" : "grey"}
          label={t(`status.${row.status === "active" ? "active" : "inactive"}`)}
        />
      ),
    },
  ];

  return (
    <Box sx={{ flex: 1, minHeight: 0 }}>
      <AccountsList
        aria-label={t("customerAdvances.listAria")}
        card={{ title: ["name"], tag: "status" }}
        columns={columns}
        rows={rows}
        getRowKey={(row) => row.id}
        isLoading={query.isLoading}
        emptyMessage={t("customerAdvances.empty")}
        minWidth={BANK_ACCOUNTS_TABLE_MIN_WIDTH}
        {...(access.customerAdvanceRoute === null
          ? {}
          : {
              onRowClick: (row: Account) => {
                void navigate(`${access.customerAdvanceRoute ?? ""}/${row.id}`);
              },
            })}
      />
      {isCreating && <CustomerAdvanceAccountDialog onClose={onCloseCreate} />}
    </Box>
  );
};
