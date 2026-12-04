import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type LotteryCustomerAdvanceAccountFieldsFragment,
  useDeleteLotteryCustomerAdvanceAccountMutation,
  useUpdateLotteryCustomerAdvanceAccountMutation,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { Dialog } from "@repo/ui/dialog";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Tooltip } from "@repo/ui/tooltip";
import { Typography } from "@repo/ui/typography";

import { useCloseItemTabs } from "@/hooks/base/useCloseItemTabs";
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

type Account = LotteryCustomerAdvanceAccountFieldsFragment;
type Field = "name" | "phone" | "note";

const FIELDS: readonly Field[] = ["name", "phone", "note"];

const GRID_SX = {
  display: "grid",
  gap: 2,
  gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)" },
} as const;

/**
 * 客戶代墊款帳戶詳情頂部列的 [停用帳戶 / 重新啟用]、[刪除帳戶](要 `abilities.canEdit`;刪除只在沒有交易時)。
 * 停用後交班結帳與看板的帳戶選單不再列出,已有的餘額照樣看得到、可以沖正。
 */
export const CustomerAdvanceStatusActions = ({
  account,
  listRoute,
  viewRoute,
}: {
  account: Account;
  listRoute: string | null;
  viewRoute: string | null;
}) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const closeItemTabs = useCloseItemTabs();
  const invalidate = useInvalidateAccounts();
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);
  const isActive = account.status === "active";
  const feedbackError = (error: unknown) =>
    t(`errors.${accountsErrorOf(error).code}`);
  const update = useUpdateLotteryCustomerAdvanceAccountMutation(
    session.client,
    useMutationFeedback({
      success: t("feedback.saveSuccess"),
      error: feedbackError,
      onSuccess: invalidate,
    }),
  );
  const remove = useDeleteLotteryCustomerAdvanceAccountMutation(
    session.client,
    useMutationFeedback({
      success: t("feedback.deleteSuccess"),
      error: feedbackError,
      onSuccess: () => {
        invalidate();
        closeItemTabs({ pageRoutes: [viewRoute], id: account.id, listRoute });
      },
    }),
  );

  return (
    <>
      <Button
        variant="text"
        color={isActive ? "error" : "primary"}
        disabled={update.isPending}
        onClick={() => {
          update.mutate({
            input: {
              id: account.id,
              status: isActive ? "inactive" : "active",
            },
          });
        }}
      >
        {isActive ? t("accountView.deactivate") : t("accountView.activate")}
      </Button>
      <Tooltip
        title={
          account.hasTransactions ? t("customerAdvances.view.deleteHint") : ""
        }
      >
        <Button
          variant="text"
          color="error"
          disabled={!account.abilities.canDelete}
          onClick={() => {
            setConfirmingDelete(true);
          }}
        >
          {t("accountView.delete")}
        </Button>
      </Tooltip>
      {isConfirmingDelete && (
        <Dialog
          open
          onClose={() => {
            setConfirmingDelete(false);
          }}
          maxWidth="xs"
          title={t("accountView.deleteDialog.title")}
          actions={
            <>
              <Button
                variant="text"
                onClick={() => {
                  setConfirmingDelete(false);
                }}
              >
                {t("accountView.deleteDialog.cancel")}
              </Button>
              <Button
                color="error"
                disabled={remove.isPending}
                onClick={() => {
                  setConfirmingDelete(false);
                  remove.mutate({ id: account.id });
                }}
              >
                {t("accountView.deleteDialog.confirm")}
              </Button>
            </>
          }
        >
          <Typography variant="body2">
            {t("accountView.deleteDialog.body", { label: account.name })}
          </Typography>
        </Dialog>
      )}
    </>
  );
};

/** 客戶代墊款帳戶設定(要 `abilities.canEdit`):客戶名稱、電話、備註;分店建立後不能改(C1)。 */
export const CustomerAdvanceSettingsCard = ({
  account,
}: {
  account: Account;
}) => {
  const t = useTranslations("admin.lotteryAccounts");
  const { session } = useSession();
  const invalidate = useInvalidateAccounts();
  const [values, setValues] = useState(() => ({
    name: account.name,
    phone: account.phone ?? "",
    note: account.note ?? "",
  }));
  const [fieldErrors, setFieldErrors] = useState<FieldErrorTexts<Field>>({});
  const update = useUpdateLotteryCustomerAdvanceAccountMutation(
    session.client,
    useMutationFeedback({
      success: t("feedback.saveSuccess"),
      error: (error: unknown) =>
        accountErrorTextsOf(accountsErrorOf(error), FIELDS, t).summary,
      onSuccess: invalidate,
      onError: (error: unknown) => {
        setFieldErrors(
          accountErrorTextsOf(accountsErrorOf(error), FIELDS, t).texts,
        );
      },
    }),
  );
  const change = (key: Field, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => withoutFieldError(current, key));
  };
  const save = () => {
    if (values.name.trim() === "") {
      setFieldErrors(accountFormatErrorsOf(["name"], t));
      return;
    }
    update.mutate({
      input: {
        id: account.id,
        name: values.name.trim(),
        phone: values.phone.trim(),
        note: values.note.trim(),
      },
    });
  };
  const text = (field: Field, isMultiline = false) => (
    <TextField
      label={t(`customerAdvances.fields.${field}`)}
      value={values[field]}
      required={field === "name"}
      multiline={isMultiline}
      error={fieldErrors[field] !== undefined}
      helperText={fieldErrors[field]}
      onChange={(event) => {
        change(field, event.target.value);
      }}
    />
  );

  return (
    <Card sx={{ px: { xs: 2, sm: 3 }, py: 2 }}>
      <Stack spacing={2}>
        <Typography variant="h6">{t("accountView.settings")}</Typography>
        <Box sx={GRID_SX}>
          {text("name")}
          {text("phone")}
        </Box>
        {text("note", true)}
        <Stack direction="row" sx={{ justifyContent: "flex-end" }}>
          <Button onClick={save} disabled={update.isPending}>
            {t("accountView.save")}
          </Button>
        </Stack>
      </Stack>
    </Card>
  );
};
