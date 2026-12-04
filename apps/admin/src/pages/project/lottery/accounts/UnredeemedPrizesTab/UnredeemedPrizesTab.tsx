import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, formatTemporal } from "@repo/domain/form";
import {
  UNREDEEMED_PRIZE_STATUSES,
  type UnredeemedPrizeStatus,
} from "@repo/domain/project/lottery-accounts";
import {
  type LotteryUnredeemedPrizeFieldsFragment,
  useLotteryUnredeemedPrizesQuery,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import type { TableColumn } from "@repo/ui/table";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import { useUrlState } from "@/hooks/base/useUrlState";

import { AccountsList } from "../AccountsList/AccountsList";
import {
  UNREDEEMED_PRIZES_TABLE_MIN_WIDTH,
  moneyText,
} from "../accounts-config";
import { RecordUnredeemedPrizeDialog } from "./RecordUnredeemedPrizeDialog";
import { UnredeemedPrizeDetailDialog } from "./UnredeemedPrizeDetailDialog";
import { UnredeemedPrizeStatusTag } from "./UnredeemedPrizeStatusTag";
import {
  EMPTY_REGISTER_PREFILL,
  hasRegisterPrefill,
  prizeSchema,
  prizesFilterSchema,
  registerPrefillSchema,
} from "./unredeemed-prize-url";
import { useTicketText } from "./useTicketText";

type Prize = LotteryUnredeemedPrizeFieldsFragment;

/** 狀態篩選的「全部」。 */
const ALL = "";

/** 網址裡的狀態(手改過、不認得的當全部)。 */
const statusOf = (value: string): UnredeemedPrizeStatus | typeof ALL =>
  (UNREDEEMED_PRIZE_STATUSES as readonly string[]).includes(value)
    ? (value as UnredeemedPrizeStatus)
    : ALL;

export interface UnredeemedPrizesTabProps {
  /** 右上 [+ 登記銀未兌] 按下後由頁面打開 */
  isCreating: boolean;
  onCloseCreate: () => void;
}

/**
 * 銀未兌分頁(客戶回饋 2026-12 B5–B9;Figma AC-10):日期、分店、刮刮樂、中獎金額、稅額、給客戶、扣款帳戶、狀態;
 * 上方是未領獎的筆數與給客戶合計。點列打開詳情(照片、[已領獎]、[沖正])。登記時分店看可見範圍。
 * 網址:`prizes`(狀態篩選)、`prize`(打開的那一筆;銀行帳戶交易的摘要也連到這裡)、
 * `register`(店面兌獎超過 5,000 的 [登記銀未兌] 帶入的分店、編號、金額)。
 */
export const UnredeemedPrizesTab = ({
  isCreating,
  onCloseCreate,
}: UnredeemedPrizesTabProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const ticketText = useTicketText();
  const { session } = useSession();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const [filters, setFilters] = useUrlState("prizes", prizesFilterSchema);
  const [openId, setOpenId] = useUrlState("prize", prizeSchema);
  const [prefill, setPrefill] = useUrlState("register", registerPrefillSchema);
  const status = statusOf(filters.status);
  const query = useLotteryUnredeemedPrizesQuery(session.client, {
    input: status === ALL ? {} : { status },
  });
  const result = query.data?.lotteryUnredeemedPrizes;
  const rows = result?.items ?? [];
  const isRegistering = isCreating || hasRegisterPrefill(prefill);

  const columns: TableColumn<Prize>[] = [
    {
      key: "date",
      header: t("unredeemedPrizes.columns.date"),
      render: (row) =>
        formatTemporal(row.occurredAt, { type: "monthDay", timezone }),
    },
    {
      key: "org",
      header: t("unredeemedPrizes.columns.org"),
      render: (row) => row.org.name,
    },
    {
      key: "ticket",
      header: t("unredeemedPrizes.columns.ticket"),
      isEmphasized: true,
      // 別家店的張前面標「外店」(Figma AC-10)
      render: (row) => ticketText(row) ?? "—",
    },
    {
      key: "prize",
      header: t("unredeemedPrizes.columns.prize"),
      align: "right",
      render: (row) => moneyText(row.prizeAmount),
    },
    {
      key: "tax",
      header: t("unredeemedPrizes.columns.tax"),
      align: "right",
      render: (row) => moneyText(row.incomeTax + row.stampTax),
    },
    {
      key: "payout",
      header: t("unredeemedPrizes.columns.payout"),
      align: "right",
      render: (row) => moneyText(row.payoutAmount),
    },
    {
      key: "account",
      header: t("unredeemedPrizes.columns.account"),
      render: (row) =>
        row.debitAccount?.label ?? t("unredeemedPrizes.noDebitCell"),
    },
    {
      key: "status",
      header: t("unredeemedPrizes.columns.status"),
      width: 96,
      render: (row) => <UnredeemedPrizeStatusTag status={row.status} />,
    },
  ];

  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={2}
        sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
      >
        <SelectField
          label={t("unredeemedPrizes.filters.status")}
          value={status}
          displayEmpty
          options={[
            { value: ALL, label: t("unredeemedPrizes.filters.all") },
            ...UNREDEEMED_PRIZE_STATUSES.map((status) => ({
              value: status,
              label: t(`unredeemedPrizes.statuses.${status}`),
            })),
          ]}
          onChange={(next) => {
            setFilters({ status: next });
          }}
          sx={{ minWidth: 160 }}
        />
        {result === undefined ? null : (
          <Typography variant="body2" color="textSecondary">
            {t("unredeemedPrizes.summary", {
              count: result.unclaimedCount,
              amount: moneyText(result.unclaimedPayout),
            })}
          </Typography>
        )}
      </Stack>
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <AccountsList
          aria-label={t("unredeemedPrizes.listAria")}
          card={{ title: ["date", "ticket"], tag: "status" }}
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
          isLoading={query.isLoading}
          emptyMessage={t("unredeemedPrizes.empty")}
          minWidth={UNREDEEMED_PRIZES_TABLE_MIN_WIDTH}
          onRowClick={(row: Prize) => {
            setOpenId(row.id);
          }}
        />
      </Box>
      {openId === "" ? null : (
        <UnredeemedPrizeDetailDialog
          id={openId}
          onClose={() => {
            setOpenId("");
          }}
        />
      )}
      {isRegistering && (
        <RecordUnredeemedPrizeDialog
          prefill={prefill}
          onClose={() => {
            setPrefill(EMPTY_REGISTER_PREFILL);
            onCloseCreate();
          }}
        />
      )}
    </Stack>
  );
};
