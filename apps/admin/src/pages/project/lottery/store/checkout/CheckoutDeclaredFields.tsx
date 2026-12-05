import { useTranslations } from "use-intl";

import { CHECKOUT_ADVANCE_DIRECTIONS } from "@repo/domain/project/lottery-accounts";
import { useLotteryCustomerAdvanceAccountOptionsQuery } from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";

import type {
  CheckoutAdvanceInput,
  CheckoutDeclaredFlow,
  DeclaredMoneyField,
} from "./useCheckoutDeclared";

export interface CheckoutDeclaredFieldsProps {
  orgId: string;
  declared: CheckoutDeclaredFlow;
}

const MONEY_FIELDS: readonly DeclaredMoneyField[] = [
  "computerSales",
  "computerRedemptions",
  "giftTotal",
  "sportsBalance",
];

/**
 * 交班第 ③ 步左欄的申報(客戶回饋 2026-12;Figma ST-18-2):「交班時輸入(台彩投注機、運彩機)」四個金額(含這一班贈送總金額,2026-12-06),
 * 「客戶代墊款」列(帳戶只列這一班分店使用中的;方向 代墊 / 應付客戶;金額;備註)。空白當 0。
 */
export const CheckoutDeclaredFields = ({
  orgId,
  declared,
}: CheckoutDeclaredFieldsProps) => {
  const t = useTranslations("admin.lotteryStore.checkout.drawer.declared");
  const { session } = useSession();
  const options = useLotteryCustomerAdvanceAccountOptionsQuery(
    session.client,
    { orgId },
    { enabled: orgId !== "" },
  );
  const accounts = options.data?.lotteryCustomerAdvanceAccountOptions ?? [];
  const has = (key: string) => declared.problems.includes(key);
  const rowError = (
    row: CheckoutAdvanceInput,
    index: number,
    field: "accountId" | "amount",
  ) =>
    // 剛新增、還沒填任何東西的列先不標紅(下一步按鈕照樣擋)
    (row.accountId !== "" || row.amount.trim() !== "") &&
    has(`customerAdvances.${String(index)}.${field}`);
  const helperOf = (field: (typeof MONEY_FIELDS)[number]) => {
    if (has(field)) return t(`errors.${field}`);
    return field === "giftTotal" ? t("giftHint") : undefined;
  };
  return (
    <Stack spacing={2} sx={{ py: 1.5 }}>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2">{t("machinesTitle")}</Typography>
        {MONEY_FIELDS.map((field) => (
          <TextField
            key={field}
            label={t(`fields.${field}`)}
            value={declared.money[field]}
            error={has(field)}
            helperText={helperOf(field)}
            slotProps={{
              htmlInput: {
                inputMode: field === "sportsBalance" ? "text" : "numeric",
              },
            }}
            onChange={(event) => {
              declared.setMoney(field, event.target.value);
            }}
          />
        ))}
        <Typography variant="caption" color="textSecondary">
          {t("sportsHint")}
        </Typography>
      </Stack>
      <Stack spacing={1.5}>
        <Typography variant="subtitle2">{t("advancesTitle")}</Typography>
        {declared.rows.map((row, index) => (
          <Box
            key={row.key}
            role="group"
            aria-label={t("rowAria", { index: index + 1 })}
            sx={{
              display: "grid",
              gap: 1,
              gridTemplateColumns: { xs: "1fr 1fr", sm: "2fr 1fr 1fr auto" },
              alignItems: "start",
            }}
          >
            <SelectField
              label={t("account")}
              value={row.accountId}
              required
              error={rowError(row, index, "accountId")}
              helperText={
                accounts.length === 0 && !options.isLoading
                  ? t("noAccount")
                  : undefined
              }
              options={accounts.map((account) => ({
                value: account.id,
                label: account.name,
              }))}
              onChange={(next: string) => {
                declared.updateRow(row.key, { accountId: next });
              }}
            />
            <SelectField
              label={t("direction")}
              value={row.direction}
              options={CHECKOUT_ADVANCE_DIRECTIONS.map((direction) => ({
                value: direction,
                label: t(`directions.${direction}`),
              }))}
              onChange={(next: string) => {
                const direction = CHECKOUT_ADVANCE_DIRECTIONS.find(
                  (value) => value === next,
                );
                if (direction !== undefined) {
                  declared.updateRow(row.key, { direction });
                }
              }}
            />
            <TextField
              label={t("amount")}
              value={row.amount}
              required
              error={rowError(row, index, "amount")}
              helperText={
                rowError(row, index, "amount") ? t("errors.amount") : undefined
              }
              slotProps={{ htmlInput: { inputMode: "numeric" } }}
              onChange={(event) => {
                declared.updateRow(row.key, { amount: event.target.value });
              }}
            />
            <Button
              variant="text"
              color="error"
              onClick={() => {
                declared.removeRow(row.key);
              }}
            >
              {t("remove")}
            </Button>
            <TextField
              label={t("note")}
              value={row.note}
              sx={{ gridColumn: "1 / -1" }}
              onChange={(event) => {
                declared.updateRow(row.key, { note: event.target.value });
              }}
            />
          </Box>
        ))}
        <Box>
          <Button variant="outlined" onClick={declared.addRow}>
            {t("add")}
          </Button>
        </Box>
        <Typography variant="caption" color="textSecondary">
          {t("advancesHint")}
        </Typography>
      </Stack>
    </Stack>
  );
};
