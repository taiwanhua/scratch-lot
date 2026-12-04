import { useState } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import { unredeemedPrizeClaimDefaultOf } from "@repo/domain/project/lottery-accounts";
import {
  type LotteryUnredeemedPrizeFieldsFragment,
  useClaimLotteryUnredeemedPrizeMutation,
  useLotteryUnredeemedPrizeAccountsQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { DatePicker } from "@repo/ui/date-picker";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import {
  type FieldErrorTexts,
  withoutFieldError,
} from "@/lib/base/field-errors";
import {
  localDayInstantOf,
  localDayTextOf,
} from "@/lib/base/form-engine/local-day";
import { accountsErrorOf } from "@/lib/project/lottery/accounts-error";

import {
  accountErrorTextsOf,
  accountFormatErrorsOf,
} from "../account-field-errors";
import { useInvalidateAccounts } from "../useInvalidateAccounts";

type Field = "claimedAt" | "amount" | "accountId";

const FIELDS: readonly Field[] = ["claimedAt", "amount", "accountId"];

export interface ClaimUnredeemedPrizeDialogProps {
  prize: LotteryUnredeemedPrizeFieldsFragment;
  onClose: () => void;
}

/**
 * [已領獎](客戶回饋 2026-12 B5;Figma AC-11b):領獎日期(不能是已關帳的月份)、入帳金額(預設 = 中獎金額 − 稅額)、
 * 入帳帳戶(那家分店能用的使用中帳戶)→ 記一筆銀行「兌獎入帳」,狀態改成已領獎。
 */
export const ClaimUnredeemedPrizeDialog = ({
  prize,
  onClose,
}: ClaimUnredeemedPrizeDialogProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const isMobile = useBreakpointDown("sm");
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const invalidate = useInvalidateAccounts();
  const [date, setDate] = useState<string | null>(
    localDayTextOf(new Date(), timezone),
  );
  const [amount, setAmount] = useState(
    String(unredeemedPrizeClaimDefaultOf(prize)),
  );
  const [accountId, setAccountId] = useState(prize.debitAccount?.id ?? "");
  const [fieldErrors, setFieldErrors] = useState<FieldErrorTexts<Field>>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const clearError = (field: Field) => {
    setFieldErrors((current) => withoutFieldError(current, field));
  };
  const accounts = useLotteryUnredeemedPrizeAccountsQuery(
    session.client,
    { orgId: prize.org.id },
    { retry: false },
  );
  const options = accounts.data?.lotteryUnredeemedPrizeAccounts ?? [];

  const claim = useClaimLotteryUnredeemedPrizeMutation(
    session.client,
    useMutationFeedback({
      success: t("unredeemedPrizes.claimSuccess"),
      error: (error: unknown) =>
        accountErrorTextsOf(accountsErrorOf(error), FIELDS, t).summary,
      onSuccess: () => {
        invalidate();
        onClose();
      },
      onError: (error: unknown) => {
        const { texts, summary } = accountErrorTextsOf(
          accountsErrorOf(error),
          FIELDS,
          t,
        );
        setFieldErrors(texts);
        setErrorText(summary);
      },
    }),
  );

  const submit = () => {
    const claimedAt = localDayInstantOf(date, timezone);
    const value = Number(amount.trim());
    const invalid: Field[] = [];
    if (claimedAt === null) {
      invalid.push("claimedAt");
    }
    if (amount.trim() === "" || !Number.isInteger(value) || value <= 0) {
      invalid.push("amount");
    }
    if (accountId === "") {
      invalid.push("accountId");
    }
    setFieldErrors(accountFormatErrorsOf(invalid, t));
    setErrorText(null);
    if (invalid.length > 0 || claimedAt === null) {
      return;
    }
    claim.mutate({
      input: { id: prize.id, claimedAt, amount: value, accountId },
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      fullScreen={isMobile}
      title={t("unredeemedPrizes.claimTitle", {
        ticket: prize.ticketLabel ?? "—",
      })}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("unredeemedPrizes.cancel")}
          </Button>
          <Button disabled={claim.isPending} onClick={submit}>
            {t("unredeemedPrizes.claimSubmit")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {errorText === null ? null : (
          <Alert severity="error">{errorText}</Alert>
        )}
        <DatePicker
          label={t("unredeemedPrizes.fields.claimedAt")}
          value={date}
          required
          fullWidth
          error={fieldErrors.claimedAt !== undefined}
          helperText={fieldErrors.claimedAt}
          onChange={(value) => {
            setDate(value);
            clearError("claimedAt");
          }}
        />
        <TextField
          label={t("unredeemedPrizes.fields.claimAmount")}
          value={amount}
          required
          error={fieldErrors.amount !== undefined}
          helperText={fieldErrors.amount}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          onChange={(event) => {
            setAmount(event.target.value);
            clearError("amount");
          }}
        />
        <SelectField
          label={t("unredeemedPrizes.fields.claimAccount")}
          value={accountId}
          required
          options={options.map((account) => ({
            value: account.id,
            label: account.label,
          }))}
          error={fieldErrors.accountId !== undefined}
          helperText={fieldErrors.accountId}
          onChange={(value) => {
            setAccountId(value);
            clearError("accountId");
          }}
        />
        <Typography variant="caption" color="textSecondary">
          {t("unredeemedPrizes.claimHint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
