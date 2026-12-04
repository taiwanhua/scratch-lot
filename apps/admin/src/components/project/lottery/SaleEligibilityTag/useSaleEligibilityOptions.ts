import { useTranslations } from "use-intl";

/** 合格銷售篩選的選項(全部 + 三種);值 `""` = 全部。 */
export const useSaleEligibilityOptions = (allLabel: string) => {
  const t = useTranslations("admin.lotteryInventory.saleEligibility");
  return [
    { value: "", label: allLabel },
    { value: "qualified", label: t("qualified") },
    { value: "unqualified", label: t("unqualified") },
    { value: "unknown", label: t("unknown") },
  ];
};
