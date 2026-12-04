import { useTranslations } from "use-intl";

import { SelectField } from "@repo/ui/select-field";
import { TextField } from "@repo/ui/text-field";

import { NO_ACCOUNT } from "./record-unredeemed-prize-form";

export interface UnredeemedPrizeDebitFieldsProps {
  accounts: readonly { id: string; label: string }[];
  accountId: string;
  /** 扣款金額的文字(沒手動改過 = 給客戶金額) */
  amount: string;
  accountError: string | undefined;
  amountError: string | undefined;
  onAccountChange: (accountId: string) => void;
  onAmountChange: (amount: string) => void;
}

/**
 * 登記銀未兌的「從銀行帳戶扣款」與「扣款金額」(Figma AC-11a;使用者 2026-12-04 定):選了扣款帳戶才出現扣款金額,
 * 預設 = 給客戶金額、可改小(0 < 扣款金額 ≤ 給客戶金額);銀行「銀未兌」支出只記扣款金額,剩下的是店外帶來的現金。
 */
export const UnredeemedPrizeDebitFields = ({
  accounts,
  accountId,
  amount,
  accountError,
  amountError,
  onAccountChange,
  onAmountChange,
}: UnredeemedPrizeDebitFieldsProps) => {
  const t = useTranslations("admin.lotteryAccounts.unredeemedPrizes");
  return (
    <>
      <SelectField
        label={t("fields.debitAccount")}
        value={accountId}
        displayEmpty
        options={[
          { value: NO_ACCOUNT, label: t("noDebit") },
          ...accounts.map((account) => ({
            value: account.id,
            label: account.label,
          })),
        ]}
        error={accountError !== undefined}
        helperText={accountError}
        onChange={onAccountChange}
      />
      {accountId === NO_ACCOUNT ? null : (
        <TextField
          label={t("fields.debitAmount")}
          value={amount}
          required
          error={amountError !== undefined}
          helperText={amountError ?? t("debitAmountHint")}
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          onChange={(event) => {
            onAmountChange(event.target.value);
          }}
        />
      )}
    </>
  );
};
