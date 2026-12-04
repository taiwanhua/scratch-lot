import { useTranslations } from "use-intl";

/** 停售日的標籤文字;正常 = null(不掛標籤)。 */
export const useDiscontinuedLabel = () => {
  const t = useTranslations("admin.lotteryMasterData.discontinued");
  return (state: string, days: number | null | undefined): string | null => {
    if (state === "expired") {
      return t("expired");
    }
    if (state === "expiring") {
      return t("expiring", { days: days ?? 0 });
    }
    return null;
  };
};

/** 停售日篩選的選項(全部 + 30 天內停售 / 已過停售日);值 `""` = 全部。 */
export const useDiscontinuedFilterOptions = (allLabel: string) => {
  const t = useTranslations("admin.lotteryMasterData.discontinued");
  return [
    { value: "", label: allLabel },
    { value: "expiring", label: t("filterOptions.expiring") },
    { value: "expired", label: t("filterOptions.expired") },
  ];
};
