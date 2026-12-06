import { useTranslations } from "use-intl";

import type { LotteryCheckoutQuery } from "@repo/graphql";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { moneyText } from "../store-text";
import { signedMoneyText } from "./checkout-text";

export type CheckoutDeclaredDetail = NonNullable<
  NonNullable<LotteryCheckoutQuery["lotteryCheckout"]>["declared"]
>;

const Line = ({ label, value }: { label: string; value: string }) => (
  <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
    <Typography variant="body2" color="textSecondary">
      {label}
    </Typography>
    <Typography variant="body2" sx={{ textAlign: "right" }}>
      {value}
    </Typography>
  </Stack>
);

/**
 * 結帳單檢視的第 ③ 步申報原始數字(客戶回饋 2026-12):電腦型總銷售 / 總兌獎、運動彩券現金結餘、每一列客戶代墊款
 * (帳戶名是送出當下的)。應有現金逐項裡已有三項合計,這裡是明細。
 */
export const CheckoutDeclaredSummary = ({
  declared,
}: {
  /** 舊的結帳單、日結沒有申報 = 不顯示 */
  declared: CheckoutDeclaredDetail | null | undefined;
}) => {
  const t = useTranslations("admin.lotteryStore.checkout.drawer.declared");
  if (declared == null) {
    return null;
  }
  return (
    <Stack spacing={0.5} sx={{ py: 1.5 }}>
      <Typography variant="subtitle2">{t("machinesTitle")}</Typography>
      <Line
        label={t("fields.computerSales")}
        value={moneyText(declared.computerSales)}
      />
      <Line
        label={t("fields.computerRedemptions")}
        value={moneyText(declared.computerRedemptions)}
      />
      <Line
        label={t("fields.giftTotal")}
        value={moneyText(declared.giftTotal)}
      />
      <Line
        label={t("fields.sportsBalance")}
        value={signedMoneyText(declared.sportsBalance)}
      />
      {declared.customerAdvances.length === 0 ? null : (
        <Typography variant="subtitle2" sx={{ pt: 1 }}>
          {t("advancesTitle")}
        </Typography>
      )}
      {declared.customerAdvances.map((row, index) => (
        <Line
          key={`${row.accountId}-${String(index)}`}
          label={[
            t("rowText", {
              name: row.accountName,
              direction: t(`directions.${row.direction}`),
            }),
            ...(row.note == null || row.note === "" ? [] : [row.note]),
          ].join(" · ")}
          value={signedMoneyText(
            row.direction === "advance" ? -row.amount : row.amount,
          )}
        />
      ))}
    </Stack>
  );
};
