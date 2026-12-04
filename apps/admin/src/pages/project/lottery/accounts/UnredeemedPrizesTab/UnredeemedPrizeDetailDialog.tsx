import { type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, formatTemporal } from "@repo/domain/form";
import { useLotteryUnredeemedPrizeQuery } from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { CircularProgress } from "@repo/ui/circular-progress";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";

import { moneyText } from "../accounts-config";
import { ClaimUnredeemedPrizeDialog } from "./ClaimUnredeemedPrizeDialog";
import { ReverseUnredeemedPrizeDialog } from "./ReverseUnredeemedPrizeDialog";
import { UnredeemedPrizeStatusTag } from "./UnredeemedPrizeStatusTag";
import { useTicketText } from "./useTicketText";

const Line = ({ label, value }: { label: string; value: ReactNode }) => (
  <Stack direction="row" spacing={2} sx={{ justifyContent: "space-between" }}>
    <Typography variant="body2" color="textSecondary">
      {label}
    </Typography>
    <Typography variant="body2" sx={{ textAlign: "right" }}>
      {value}
    </Typography>
  </Stack>
);

/** 扣款金額(沒選扣款帳戶 = null → 不顯示)。 */
const DebitAmountLine = ({
  label,
  amount,
}: {
  label: string;
  amount: number | null | undefined;
}) =>
  amount === null || amount === undefined ? null : (
    <Line label={label} value={moneyText(amount)} />
  );

export interface UnredeemedPrizeDetailDialogProps {
  id: string;
  onClose: () => void;
}

/**
 * 銀未兌詳情(客戶回饋 2026-12 B5;Figma AC-11c):照片(簽名網址)、金額與稅額
 * (改過系統算的值時並列系統值)、刮刮樂(外店標記)、扣款帳戶與扣款金額、狀態;未領獎時有 [已領獎](AC-11b)與 [沖正]。
 * 已領獎要改回未領獎:到入帳的銀行帳戶沖正那一筆「兌獎入帳」。
 */
export const UnredeemedPrizeDetailDialog = ({
  id,
  onClose,
}: UnredeemedPrizeDetailDialogProps) => {
  const t = useTranslations("admin.lotteryAccounts.unredeemedPrizes");
  const ticketText = useTicketText();
  const { session } = useSession();
  const isMobile = useBreakpointDown("sm");
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const [action, setAction] = useState<"claim" | "reverse" | null>(null);
  const query = useLotteryUnredeemedPrizeQuery(
    session.client,
    { id },
    { retry: false },
  );
  const detail = query.data?.lotteryUnredeemedPrize ?? null;
  const prize = detail?.item ?? null;
  const dateText = (value: string | null | undefined) =>
    value == null ? "—" : formatTemporal(value, { type: "date", timezone });
  /** 實際值;和系統算的不同時加註系統值。 */
  const withSystem = (value: number, system: number) =>
    value === system
      ? moneyText(value)
      : t("detail.withSystem", {
          value: moneyText(value),
          system: moneyText(system),
        });

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={isMobile}
      title={t("detail.title")}
      actions={
        <>
          {prize?.abilities.canReverse === true && (
            <Button
              variant="text"
              color="error"
              onClick={() => {
                setAction("reverse");
              }}
            >
              {t("detail.reverse")}
            </Button>
          )}
          {prize?.abilities.canClaim === true && (
            <Button
              onClick={() => {
                setAction("claim");
              }}
            >
              {t("detail.claim")}
            </Button>
          )}
          <Button variant="text" onClick={onClose}>
            {t("detail.close")}
          </Button>
        </>
      }
    >
      {query.isError ? (
        <Alert severity="error">{t("detail.notFound")}</Alert>
      ) : null}
      {(prize === null || detail === null) && !query.isError ? (
        <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
          <CircularProgress size={24} />
        </Box>
      ) : null}
      {prize === null || detail === null ? null : (
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Stack
            direction="row"
            sx={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <Typography variant="subtitle1">
              {ticketText(prize) ?? t("detail.noTicket")}
            </Typography>
            <UnredeemedPrizeStatusTag status={prize.status} />
          </Stack>
          {detail.photoUrl == null ? null : (
            <Box
              sx={{
                bgcolor: "grey.50",
                borderRadius: 1,
                "& img": {
                  display: "block",
                  maxWidth: "100%",
                  maxHeight: 320,
                  mx: "auto",
                },
              }}
            >
              <img src={detail.photoUrl} alt={t("detail.photoAlt")} />
            </Box>
          )}
          <Line label={t("fields.org")} value={prize.org.name} />
          <Line
            label={t("fields.occurredAt")}
            value={dateText(prize.occurredAt)}
          />
          <Line
            label={t("fields.prizeAmount")}
            value={moneyText(prize.prizeAmount)}
          />
          <Line
            label={t("fields.incomeTax")}
            value={withSystem(prize.incomeTax, prize.systemIncomeTax)}
          />
          <Line
            label={t("fields.stampTax")}
            value={withSystem(prize.stampTax, prize.systemStampTax)}
          />
          <Line
            label={t("fields.payoutAmount")}
            value={withSystem(prize.payoutAmount, prize.systemPayoutAmount)}
          />
          <Line
            label={t("fields.debitAccount")}
            value={prize.debitAccount?.label ?? t("noDebit")}
          />
          <DebitAmountLine
            label={t("fields.debitAmount")}
            amount={prize.debitAmount}
          />
          {prize.claimedAt == null ? null : (
            <Line
              label={t("detail.claimed")}
              value={t("detail.claimedValue", {
                date: dateText(prize.claimedAt),
                amount: moneyText(prize.claimAmount ?? 0),
                account: prize.claimAccount?.label ?? "—",
              })}
            />
          )}
          {prize.reversedAt == null ? null : (
            <Line
              label={t("detail.reversed")}
              value={t("detail.reversedValue", {
                date: dateText(prize.reversedAt),
                reason: prize.reverseReason ?? "",
              })}
            />
          )}
          {prize.note == null ? null : (
            <Line label={t("fields.note")} value={prize.note} />
          )}
          <Line
            label={t("detail.createdBy")}
            value={t("detail.createdByValue", {
              name: prize.createdBy?.name ?? "—",
              date: dateText(prize.createdAt),
            })}
          />
          {prize.status === "claimed" ? (
            <Typography variant="caption" color="textSecondary">
              {t("detail.unclaimHint")}
            </Typography>
          ) : null}
        </Stack>
      )}
      {prize !== null && action === "claim" && (
        <ClaimUnredeemedPrizeDialog
          prize={prize}
          onClose={() => {
            setAction(null);
          }}
        />
      )}
      {prize !== null && action === "reverse" && (
        <ReverseUnredeemedPrizeDialog
          prize={prize}
          onClose={() => {
            setAction(null);
          }}
        />
      )}
    </Dialog>
  );
};
