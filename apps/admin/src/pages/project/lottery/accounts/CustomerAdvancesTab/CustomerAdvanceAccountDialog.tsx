import { useState } from "react";
import { useTranslations } from "use-intl";

import { useCreateLotteryCustomerAdvanceAccountMutation } from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { OrgTreeSelect } from "@/components/base/OrgTreeSelect/OrgTreeSelect";
import { useMe } from "@/hooks/base/useMe";
import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import {
  type FieldErrorTexts,
  withoutFieldError,
} from "@/lib/base/field-errors";
import { accountsErrorOf } from "@/lib/project/lottery/accounts-error";

import {
  accountErrorTextsOf,
  accountFormatErrorsOf,
} from "../account-field-errors";
import { useInvalidateAccounts } from "../useInvalidateAccounts";

type Field = "orgId" | "name" | "phone" | "note";

const FIELDS: readonly Field[] = ["orgId", "name", "phone", "note"];

export interface CustomerAdvanceAccountDialogProps {
  onClose: () => void;
}

/**
 * 新增客戶代墊款帳戶(專案規格 10.5;Figma AC-08 [+ 新增客戶帳戶]):分店(預設當前組織;建立後不能改,C1)、
 * 客戶名稱(= 帳戶名,同一家店不重複)、電話(選填)、備註。
 */
export const CustomerAdvanceAccountDialog = ({
  onClose,
}: CustomerAdvanceAccountDialogProps) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const me = useMe();
  const isMobile = useBreakpointDown("sm");
  const invalidate = useInvalidateAccounts();
  const [orgId, setOrgId] = useState(me.data?.me.currentOrg?.id ?? "");
  const [values, setValues] = useState({ name: "", phone: "", note: "" });
  const [fieldErrors, setFieldErrors] = useState<FieldErrorTexts<Field>>({});
  const [errorText, setErrorText] = useState<string | null>(null);

  const create = useCreateLotteryCustomerAdvanceAccountMutation(
    session.client,
    useMutationFeedback({
      success: t("customerAdvances.createSuccess"),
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
  const change = (key: keyof typeof values, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => withoutFieldError(current, key));
  };
  const submit = () => {
    const missing: Field[] = [];
    if (orgId === "") {
      missing.push("orgId");
    }
    if (values.name.trim() === "") {
      missing.push("name");
    }
    setFieldErrors(accountFormatErrorsOf(missing, t));
    setErrorText(null);
    if (missing.length > 0) {
      return;
    }
    create.mutate({
      input: {
        orgId,
        name: values.name.trim(),
        phone: values.phone.trim() === "" ? null : values.phone.trim(),
        note: values.note.trim() === "" ? null : values.note.trim(),
      },
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      maxWidth="xs"
      fullScreen={isMobile}
      title={t("customerAdvances.createTitle")}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("customerAdvances.cancel")}
          </Button>
          <Button disabled={create.isPending} onClick={submit}>
            {t("customerAdvances.create")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {errorText === null ? null : (
          <Alert severity="error">{errorText}</Alert>
        )}
        <OrgTreeSelect
          scope="visible"
          label={t("customerAdvances.fields.org")}
          value={orgId === "" ? [] : [orgId]}
          fullWidth
          error={fieldErrors.orgId !== undefined}
          helperText={fieldErrors.orgId}
          onChange={(ids) => {
            setOrgId(ids.at(0) ?? "");
            setFieldErrors((current) => withoutFieldError(current, "orgId"));
          }}
        />
        <TextField
          label={t("customerAdvances.fields.name")}
          value={values.name}
          required
          error={fieldErrors.name !== undefined}
          helperText={fieldErrors.name}
          onChange={(event) => {
            change("name", event.target.value);
          }}
        />
        <TextField
          label={t("customerAdvances.fields.phone")}
          value={values.phone}
          error={fieldErrors.phone !== undefined}
          helperText={fieldErrors.phone}
          onChange={(event) => {
            change("phone", event.target.value);
          }}
        />
        <TextField
          label={t("customerAdvances.fields.note")}
          value={values.note}
          multiline
          error={fieldErrors.note !== undefined}
          helperText={fieldErrors.note}
          onChange={(event) => {
            change("note", event.target.value);
          }}
        />
        <Typography variant="caption" color="textSecondary">
          {t("customerAdvances.createHint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
