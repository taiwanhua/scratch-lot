import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type LotteryUnredeemedPrizeFieldsFragment,
  useReverseLotteryUnredeemedPrizeMutation,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import { accountsErrorOf } from "@/lib/project/lottery/accounts-error";

import {
  accountErrorTextsOf,
  accountFormatText,
} from "../account-field-errors";
import { moneyText } from "../accounts-config";
import { useInvalidateAccounts } from "../useInvalidateAccounts";

const FIELDS = ["reason"] as const;

export interface ReverseUnredeemedPrizeDialogProps {
  prize: LotteryUnredeemedPrizeFieldsFragment;
  onClose: () => void;
}

/**
 * 銀未兌沖正(客戶回饋 2026-12 B7;只限未領獎):原因必填。登記時有扣款的那一筆銀行「銀未兌」一起反向;
 * 刮刮樂的票號鎖放開(可以重新登記或在店面兌獎)。
 */
export const ReverseUnredeemedPrizeDialog = ({
  prize,
  onClose,
}: ReverseUnredeemedPrizeDialogProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const isMobile = useBreakpointDown("sm");
  const invalidate = useInvalidateAccounts();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [errorText, setErrorText] = useState<string | null>(null);
  const reverse = useReverseLotteryUnredeemedPrizeMutation(
    session.client,
    useMutationFeedback({
      success: t("feedback.reverseSuccess"),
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
        setReasonError(texts.reason);
        setErrorText(summary);
      },
    }),
  );
  const submit = () => {
    if (reason.trim() === "") {
      setReasonError(accountFormatText(t, "reason"));
      return;
    }
    setErrorText(null);
    reverse.mutate({ input: { id: prize.id, reason: reason.trim() } });
  };
  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      fullScreen={isMobile}
      title={t("unredeemedPrizes.reverseTitle")}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("unredeemedPrizes.cancel")}
          </Button>
          <Button color="error" onClick={submit} disabled={reverse.isPending}>
            {t("unredeemedPrizes.reverseSubmit")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {errorText === null ? null : (
          <Alert severity="error">{errorText}</Alert>
        )}
        <Typography variant="body2">
          {t("unredeemedPrizes.reverseTarget", {
            ticket: prize.ticketLabel ?? "—",
            amount: moneyText(prize.payoutAmount),
          })}
        </Typography>
        <TextField
          label={t("unredeemedPrizes.fields.reason")}
          value={reason}
          required
          error={reasonError !== undefined}
          helperText={reasonError}
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(undefined);
          }}
        />
        <Typography variant="caption" color="textSecondary">
          {t("unredeemedPrizes.reverseHint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
