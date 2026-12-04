import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations } from "use-intl";

import { customerPayoutLimitOf } from "@repo/domain/project/lottery-accounts";
import {
  type LotteryStoreShiftFieldsFragment,
  useCollectLotteryCustomerAdvanceMutation,
  useLotteryCustomerAdvanceAccountOptionsQuery,
  usePayLotteryCustomerMutation,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import {
  type FieldErrorTexts,
  withoutFieldError,
} from "@/lib/base/field-errors";

import { storeErrorTextsOf, storeFormatErrorsOf } from "../store-field-errors";
import { moneyText } from "../store-text";
import { STORE_BOARD_QUERY_KEY } from "./board-query";

/** `collect` 客戶代墊款收回(外部 → 抽屜)/ `payout` 支付客戶運動彩金(抽屜 → 外部)。 */
export type CustomerCashKind = "collect" | "payout";

/** 寫入成功後交給列印的資料(58mm 收回單 / 支付單)。 */
export interface CustomerCashCommitted {
  kind: CustomerCashKind;
  movementId: string;
  cashPointPrinterId: string | null;
  customerName: string;
  amount: number;
  note: string | null;
}

export interface CustomerCashDialogProps {
  kind: CustomerCashKind;
  shift: LotteryStoreShiftFieldsFragment;
  /** 看板的分店(帳戶選單 = 這家店使用中的客戶代墊款帳戶) */
  orgId: string;
  cashPointName: string;
  onClose: () => void;
  onCommitted?: (committed: CustomerCashCommitted) => void;
}

/** 會標回對話框的欄位(api `fields`)。 */
const FIELDS = ["amount", "accountId", "note"] as const;

/**
 * 看板 [客戶代墊款 ▾](專案規格 10.5;Figma ST-12e 收回、ST-12f 支付客戶運動彩金):寫一筆現金流水,同一個交易
 * 記客戶帳戶「收回」/「支付客戶」。支付只列「店欠客戶」的帳戶,金額不能超過它(M-2),也不能超過抽屜應有
 * (電腦型、運彩的錢交班後才算進應有,X5)。寫入成功 → `onCommitted`(看板據此自動印 58mm 單據)。
 */
export const CustomerCashDialog = ({
  kind,
  shift,
  orgId,
  cashPointName,
  onClose,
  onCommitted,
}: CustomerCashDialogProps) => {
  const t = useTranslations("admin.lotteryStore");
  const { session } = useSession();
  const queryClient = useQueryClient();
  const isMobile = useBreakpointDown("sm");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrorTexts<string>>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const options = useLotteryCustomerAdvanceAccountOptionsQuery(
    session.client,
    { orgId },
    { enabled: orgId !== "" },
  );
  const accounts = (
    options.data?.lotteryCustomerAdvanceAccountOptions ?? []
  ).filter((account) => kind === "collect" || account.balance < 0);
  const picked = accounts.find((account) => account.id === accountId) ?? null;

  const balanceText = (balance: number) => {
    if (balance > 0) {
      return t("customerCash.customerOwes", { amount: moneyText(balance) });
    }
    return balance < 0
      ? t("customerCash.storeOwes", { amount: moneyText(-balance) })
      : t("customerCash.settled");
  };
  // 支付超過抽屜應有:api 與投庫共用 `AMOUNT_EXCEEDS_DRAWER`,這裡換成支付的說法(X5)
  const errorT = (key: string, values?: Record<string, string>) =>
    key === "errors.AMOUNT_EXCEEDS_DRAWER"
      ? t("customerCash.payoutExceedsDrawer")
      : t(key, values);
  const feedback = {
    error: (error: unknown) => storeErrorTextsOf(error, FIELDS, errorT).summary,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: STORE_BOARD_QUERY_KEY });
      void queryClient.invalidateQueries({
        queryKey: useLotteryCustomerAdvanceAccountOptionsQuery
          .getKey({ orgId })
          .slice(0, 1),
      });
      onClose();
    },
    onError: (error: unknown) => {
      const { texts, summary } = storeErrorTextsOf(error, FIELDS, errorT);
      setFieldErrors(texts);
      setErrorText(summary);
    },
  };
  const committedOf = (
    payload: { movementId?: string | null; cashPointPrinterId?: string | null },
    input: { amount: number; note?: string | null },
  ) => {
    if (payload.movementId == null) {
      return;
    }
    onCommitted?.({
      kind,
      movementId: payload.movementId,
      cashPointPrinterId: payload.cashPointPrinterId ?? null,
      customerName: picked?.name ?? "",
      amount: input.amount,
      note: input.note ?? null,
    });
  };
  const collect = useCollectLotteryCustomerAdvanceMutation(
    session.client,
    useMutationFeedback({
      ...feedback,
      success: t("customerCash.collectSuccess"),
      onSuccess: (data, variables) => {
        committedOf(data.collectLotteryCustomerAdvance, variables.input);
        feedback.onSuccess();
      },
    }),
  );
  const pay = usePayLotteryCustomerMutation(
    session.client,
    useMutationFeedback({
      ...feedback,
      success: t("customerCash.payoutSuccess"),
      onSuccess: (data, variables) => {
        committedOf(data.payLotteryCustomer, variables.input);
        feedback.onSuccess();
      },
    }),
  );
  const isPending = collect.isPending || pay.isPending;
  const amountValue = Number(amount.trim());
  const isAmountValid =
    amount.trim() !== "" && Number.isInteger(amountValue) && amountValue > 0;

  const submit = () => {
    const missing: string[] = [];
    if (!isAmountValid) {
      missing.push("amount");
    }
    if (picked === null) {
      missing.push("accountId");
    }
    const errors: FieldErrorTexts<string> = storeFormatErrorsOf(missing, t);
    // 支付:不能超過這位客戶目前「店欠客戶」的金額(M-2;api 再擋一次)
    if (
      kind === "payout" &&
      picked !== null &&
      isAmountValid &&
      amountValue > customerPayoutLimitOf(picked.balance)
    ) {
      errors.amount = t("errors.CUSTOMER_PAYOUT_EXCEEDS_PAYABLE");
    }
    setFieldErrors(errors);
    setErrorText(null);
    if (Object.keys(errors).length > 0 || picked === null) {
      return;
    }
    const input = {
      shiftId: shift.id,
      accountId: picked.id,
      amount: amountValue,
      note: note.trim() === "" ? null : note.trim(),
    };
    if (kind === "collect") {
      collect.mutate({ input });
      return;
    }
    pay.mutate({ input });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      fullScreen={isMobile}
      title={t(`customerCash.${kind}DialogTitle`, { name: cashPointName })}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("cash.cancel")}
          </Button>
          <Button disabled={isPending} onClick={submit}>
            {t(`customerCash.${kind}Submit`)}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {errorText === null ? null : (
          <Alert severity="error">{errorText}</Alert>
        )}
        <Stack
          direction="row"
          sx={{ justifyContent: "space-between", alignItems: "baseline" }}
        >
          <Typography variant="body2" color="textSecondary">
            {t("cash.drawerExpected", { name: cashPointName })}
          </Typography>
          <Typography variant="h6" color="textPrimary">
            {moneyText(shift.expectedCash)}
          </Typography>
        </Stack>
        <TextField
          label={t("cash.amount")}
          value={amount}
          required
          error={fieldErrors.amount !== undefined}
          helperText={fieldErrors.amount}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          onChange={(event) => {
            setAmount(event.target.value);
            setFieldErrors((current) => withoutFieldError(current, "amount"));
          }}
        />
        <SelectField
          label={t("customerCash.account")}
          value={accountId}
          required
          error={fieldErrors.accountId !== undefined}
          helperText={
            fieldErrors.accountId ??
            (accounts.length === 0 && !options.isLoading
              ? t(`customerCash.${kind}NoAccount`)
              : undefined)
          }
          options={accounts.map((account) => ({
            value: account.id,
            label: t("customerCash.accountOption", {
              name: account.name,
              balance: balanceText(account.balance),
            }),
          }))}
          onChange={(next: string) => {
            setAccountId(next);
            setFieldErrors((current) =>
              withoutFieldError(current, "accountId"),
            );
          }}
        />
        <TextField
          label={t("cash.note")}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
        <Typography variant="caption" color="textSecondary">
          {t(`customerCash.${kind}Hint`)}
        </Typography>
      </Stack>
    </Dialog>
  );
};
