import { useTranslations } from "use-intl";

import type { LotteryPurchaseReceivingFieldsFragment } from "@repo/graphql";
import { Typography } from "@repo/ui/typography";

/** 有零散列的進貨單:點收進度分開寫整本與零散(2026-12 客戶回饋 P14;「整本 X / M、零散 Y / Z 張」)。 */
export const ScatteredProgress = ({
  receiving,
}: {
  receiving: LotteryPurchaseReceivingFieldsFragment;
}) => {
  const t = useTranslations("admin.lotteryPurchasing.receive.scattered");
  return (
    <Typography variant="body2" color="textSecondary">
      {t("progress", {
        wholeReceived: receiving.wholeReceivedCount,
        wholeTotal: receiving.wholeTotalCount,
        scatteredReceived: receiving.scatteredReceivedTickets,
        scatteredTotal: receiving.scatteredTotalTickets,
      })}
    </Typography>
  );
};
