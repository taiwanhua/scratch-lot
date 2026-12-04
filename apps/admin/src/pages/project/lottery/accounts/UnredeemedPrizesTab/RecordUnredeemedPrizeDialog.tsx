import { useState } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import {
  UNREDEEMED_PRIZE_PHOTO_COMPRESS,
  UNREDEEMED_PRIZE_PHOTO_UPLOAD_PURPOSE,
  UNREDEEMED_PRIZE_TAX_THRESHOLD,
  unredeemedPrizeAmountsOf,
} from "@repo/domain/project/lottery-accounts";
import {
  useLotteryUnredeemedPrizeAccountsQuery,
  useRecordLotteryUnredeemedPrizeMutation,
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
import { UploadField } from "@repo/ui/upload-field";

import { OrgTreeSelect } from "@/components/base/OrgTreeSelect/OrgTreeSelect";
import { type UploadedFile, useFileUpload } from "@/hooks/base/useFileUpload";
import { useMe } from "@/hooks/base/useMe";
import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { SCANNER_FIELD_ATTRIBUTE } from "@/hooks/base/useScanner/scanner-registry";
import { useScanner } from "@/hooks/base/useScanner/useScanner";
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
import { ImageCompressError } from "@/lib/base/image-compress";
import { accountsErrorOf } from "@/lib/project/lottery/accounts-error";

import {
  accountErrorTextsOf,
  accountFormatErrorsOf,
} from "../account-field-errors";
import { moneyText } from "../accounts-config";
import { useInvalidateAccounts } from "../useInvalidateAccounts";
import type { RegisterPrefill } from "./unredeemed-prize-url";

/** 視窗開著時條碼槍 / 相機讀到的碼填進刮刮樂編號(蓋過頁面其他用途)。 */
export const UNREDEEMED_PRIZE_SCAN_PURPOSE = "accounts-unredeemed-prize";

type Field =
  | "orgId"
  | "occurredAt"
  | "photoPath"
  | "prizeAmount"
  | "incomeTax"
  | "stampTax"
  | "payoutAmount"
  | "ticketCode"
  | "debitAccountId"
  | "note";

const FIELDS: readonly Field[] = [
  "orgId",
  "occurredAt",
  "photoPath",
  "prizeAmount",
  "incomeTax",
  "stampTax",
  "payoutAmount",
  "ticketCode",
  "debitAccountId",
  "note",
];

type AmountField = "prizeAmount" | "incomeTax" | "stampTax" | "payoutAmount";

/** 不扣款(扣款帳戶選填)。 */
const NO_ACCOUNT = "";

const isInteger = (text: string, min: number) => {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(value) && value >= min;
};

/** 照片壓縮 / 上傳失敗 → 欄位下的原因(讀不出圖片 / 壓不進 2MB / 上傳失敗)。 */
const photoErrorKeyOf = (error: unknown): string => {
  if (!(error instanceof ImageCompressError)) {
    return "unredeemedPrizes.photo.uploadFailed";
  }
  return error.reason === "decode"
    ? "unredeemedPrizes.photo.decodeFailed"
    : "unredeemedPrizes.photo.tooLarge";
};

/** 中獎金額改了 → 稅額、給客戶金額回到系統算的(B5;各自四捨五入到元)。 */
const amountsTextOf = (prizeText: string) => {
  const system = unredeemedPrizeAmountsOf(Number(prizeText.trim()));
  const blank = !isInteger(prizeText, 1);
  return {
    prizeAmount: prizeText,
    incomeTax: blank ? "" : String(system.incomeTax),
    stampTax: blank ? "" : String(system.stampTax),
    payoutAmount: blank ? "" : String(system.payout),
  };
};

export interface RecordUnredeemedPrizeDialogProps {
  /** 店面兌獎 [登記銀未兌] 帶入的分店、編號、金額(B6);沒有帶入 = 全空 */
  prefill: RegisterPrefill;
  onClose: () => void;
}

/**
 * 登記銀未兌(客戶回饋 2026-12 B5–B7;Figma AC-11a):分店、日期(不能是已關帳的月份)、照片(必填,先壓縮再上傳)、
 * 中獎金額 → 所得稅 20%、印花稅 0.4%(超過 5,000 才扣,各自四捨五入到元,可改)、給客戶金額;刮刮樂編號(選填,
 * 可刷;同一張整個租戶只能兌一次)、扣款帳戶(選填;選了就記一筆銀行「銀未兌」支出)、備註。
 */
export const RecordUnredeemedPrizeDialog = ({
  prefill,
  onClose,
}: RecordUnredeemedPrizeDialogProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const me = useMe();
  const isMobile = useBreakpointDown("sm");
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const invalidate = useInvalidateAccounts();
  const { upload, isUploading } = useFileUpload();
  const [orgId, setOrgId] = useState(
    prefill.org === "" ? (me.data?.me.currentOrg?.id ?? "") : prefill.org,
  );
  const [date, setDate] = useState<string | null>(
    localDayTextOf(new Date(), timezone),
  );
  const [file, setFile] = useState<File | null>(null);
  const [photo, setPhoto] = useState<UploadedFile | null>(null);
  const [amounts, setAmounts] = useState(() => amountsTextOf(prefill.prize));
  const [ticketCode, setTicketCode] = useState(prefill.code);
  const [debitAccountId, setDebitAccountId] = useState(NO_ACCOUNT);
  const [note, setNote] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrorTexts<Field>>({});
  const [errorText, setErrorText] = useState<string | null>(null);
  const clearError = (field: Field) => {
    setFieldErrors((current) => withoutFieldError(current, field));
  };

  useScanner(UNREDEEMED_PRIZE_SCAN_PURPOSE, ({ code }) => {
    setTicketCode(code);
    clearError("ticketCode");
  });

  const accounts = useLotteryUnredeemedPrizeAccountsQuery(
    session.client,
    { orgId },
    { enabled: orgId !== "", retry: false },
  );
  const accountOptions = accounts.data?.lotteryUnredeemedPrizeAccounts ?? [];

  const record = useRecordLotteryUnredeemedPrizeMutation(
    session.client,
    useMutationFeedback({
      success: t("feedback.recordSuccess"),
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

  const pickPhoto = async (picked: File | null) => {
    setFile(picked);
    setPhoto(null);
    clearError("photoPath");
    if (picked === null) {
      return;
    }
    try {
      setPhoto(
        await upload(picked, UNREDEEMED_PRIZE_PHOTO_UPLOAD_PURPOSE, {
          compress: UNREDEEMED_PRIZE_PHOTO_COMPRESS,
        }),
      );
    } catch (error) {
      setFile(null);
      setFieldErrors((current) => ({
        ...current,
        photoPath: t(photoErrorKeyOf(error)),
      }));
    }
  };

  const changeAmount = (field: AmountField, value: string) => {
    setAmounts((current) =>
      field === "prizeAmount"
        ? amountsTextOf(value)
        : { ...current, [field]: value },
    );
    clearError(field);
  };

  const submit = () => {
    const occurredAt = localDayInstantOf(date, timezone);
    const invalid: Field[] = [];
    const checks: [Field, boolean][] = [
      ["orgId", orgId === ""],
      ["occurredAt", occurredAt === null],
      ["photoPath", photo === null],
      ["prizeAmount", !isInteger(amounts.prizeAmount, 1)],
      ["incomeTax", !isInteger(amounts.incomeTax, 0)],
      ["stampTax", !isInteger(amounts.stampTax, 0)],
      ["payoutAmount", !isInteger(amounts.payoutAmount, 1)],
    ];
    for (const [field, isInvalid] of checks) {
      if (isInvalid) {
        invalid.push(field);
      }
    }
    setFieldErrors(accountFormatErrorsOf(invalid, t));
    setErrorText(null);
    if (invalid.length > 0 || occurredAt === null || photo === null) {
      return;
    }
    record.mutate({
      input: {
        orgId,
        occurredAt,
        photoPath: photo.path,
        prizeAmount: Number(amounts.prizeAmount),
        incomeTax: Number(amounts.incomeTax),
        stampTax: Number(amounts.stampTax),
        payoutAmount: Number(amounts.payoutAmount),
        ticketCode: ticketCode.trim() === "" ? null : ticketCode.trim(),
        debitAccountId: debitAccountId === NO_ACCOUNT ? null : debitAccountId,
        note: note.trim() === "" ? null : note.trim(),
      },
    });
  };

  const amountField = (field: AmountField, isRequired = true) => (
    <TextField
      label={t(`unredeemedPrizes.fields.${field}`)}
      value={amounts[field]}
      required={isRequired}
      error={fieldErrors[field] !== undefined}
      helperText={fieldErrors[field]}
      slotProps={{ htmlInput: { inputMode: "numeric" } }}
      onChange={(event) => {
        changeAmount(field, event.target.value);
      }}
      sx={{ flex: 1 }}
    />
  );

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      fullScreen={isMobile}
      title={t("unredeemedPrizes.recordTitle")}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("unredeemedPrizes.cancel")}
          </Button>
          <Button disabled={record.isPending || isUploading} onClick={submit}>
            {t("unredeemedPrizes.record")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {errorText === null ? null : (
          <Alert severity="error">{errorText}</Alert>
        )}
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <OrgTreeSelect
            scope="visible"
            label={t("unredeemedPrizes.fields.org")}
            value={orgId === "" ? [] : [orgId]}
            fullWidth
            error={fieldErrors.orgId !== undefined}
            helperText={fieldErrors.orgId}
            onChange={(ids) => {
              setOrgId(ids.at(0) ?? "");
              setDebitAccountId(NO_ACCOUNT);
              clearError("orgId");
            }}
          />
          <DatePicker
            label={t("unredeemedPrizes.fields.occurredAt")}
            value={date}
            required
            fullWidth
            error={fieldErrors.occurredAt !== undefined}
            helperText={fieldErrors.occurredAt}
            onChange={(value) => {
              setDate(value);
              clearError("occurredAt");
            }}
          />
        </Stack>
        <TextField
          label={t("unredeemedPrizes.fields.ticketCode")}
          value={ticketCode}
          error={fieldErrors.ticketCode !== undefined}
          helperText={
            fieldErrors.ticketCode ?? t("unredeemedPrizes.ticketCodeHint")
          }
          slotProps={{
            htmlInput: {
              [SCANNER_FIELD_ATTRIBUTE]: UNREDEEMED_PRIZE_SCAN_PURPOSE,
            },
          }}
          onChange={(event) => {
            setTicketCode(event.target.value);
            clearError("ticketCode");
          }}
        />
        <Stack spacing={0.5}>
          <UploadField
            label={t("unredeemedPrizes.fields.photo")}
            hint={t("unredeemedPrizes.photo.hint")}
            accept={["image/*"]}
            value={file}
            isDisabled={isUploading}
            onChange={(picked) => {
              void pickPhoto(picked);
            }}
          />
          {fieldErrors.photoPath === undefined ? null : (
            <Typography variant="caption" color="error">
              {fieldErrors.photoPath}
            </Typography>
          )}
        </Stack>
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          {amountField("prizeAmount")}
          {amountField("incomeTax")}
          {amountField("stampTax")}
        </Stack>
        {amountField("payoutAmount")}
        <Typography variant="caption" color="textSecondary">
          {t("unredeemedPrizes.taxHint", {
            threshold: moneyText(UNREDEEMED_PRIZE_TAX_THRESHOLD),
          })}
        </Typography>
        <SelectField
          label={t("unredeemedPrizes.fields.debitAccount")}
          value={debitAccountId}
          displayEmpty
          options={[
            { value: NO_ACCOUNT, label: t("unredeemedPrizes.noDebit") },
            ...accountOptions.map((account) => ({
              value: account.id,
              label: account.label,
            })),
          ]}
          error={fieldErrors.debitAccountId !== undefined}
          helperText={fieldErrors.debitAccountId}
          onChange={(value) => {
            setDebitAccountId(value);
            clearError("debitAccountId");
          }}
        />
        <TextField
          label={t("unredeemedPrizes.fields.note")}
          value={note}
          multiline
          error={fieldErrors.note !== undefined}
          helperText={fieldErrors.note}
          onChange={(event) => {
            setNote(event.target.value);
            clearError("note");
          }}
        />
        <Typography variant="caption" color="textSecondary">
          {t("unredeemedPrizes.debitHint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
