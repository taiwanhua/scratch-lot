import { useTranslations } from "use-intl";

import {
  SALE_ELIGIBILITY_TONES,
  isSaleEligibility,
} from "@repo/domain/project/lottery";
import { Tag } from "@repo/ui/tag";

export interface SaleEligibilityTagProps {
  /** api 算好的合格銷售(qualified / unqualified / unknown) */
  eligibility: string;
}

/**
 * 合格銷售標籤(庫存列表、看板卡片共用;詞彙表「合格銷售」):合格 success、不合格 error、不確定 grey。
 */
export const SaleEligibilityTag = ({
  eligibility,
}: SaleEligibilityTagProps) => {
  const t = useTranslations("admin.lotteryInventory.saleEligibility");
  const value = isSaleEligibility(eligibility) ? eligibility : "unknown";
  return <Tag tone={SALE_ELIGIBILITY_TONES[value]} label={t(value)} />;
};
