import { useTranslations } from "use-intl";

import { UNREDEEMED_PRIZE_STATUS } from "@repo/domain/project/lottery-accounts";
import { Tag } from "@repo/ui/tag";

const TONES: Readonly<Record<string, "warning" | "success">> = {
  [UNREDEEMED_PRIZE_STATUS.unclaimed]: "warning",
  [UNREDEEMED_PRIZE_STATUS.claimed]: "success",
};

/** 銀未兌的狀態標籤:未領獎(警告色)/ 已領獎(成功色)/ 已沖正(灰)。 */
export const UnredeemedPrizeStatusTag = ({ status }: { status: string }) => {
  const t = useTranslations("admin.lotteryAccounts.unredeemedPrizes");
  return <Tag tone={TONES[status] ?? "grey"} label={t(`statuses.${status}`)} />;
};
