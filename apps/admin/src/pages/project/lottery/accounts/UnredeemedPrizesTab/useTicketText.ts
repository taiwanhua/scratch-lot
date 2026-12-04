import { useTranslations } from "use-intl";

interface TicketLike {
  ticketLabel?: string | null;
  /** false = 別家店賣出的張 */
  isOwnStore?: boolean | null;
}

/**
 * 銀未兌的刮刮樂編號文字(Figma AC-10):別家店賣出的張前面標「外店」;沒填編號 = null(呼叫端決定顯示什麼)。
 */
export const useTicketText = (): ((prize: TicketLike) => string | null) => {
  const t = useTranslations("admin.lotteryAccounts.unredeemedPrizes");
  return (prize) => {
    const ticket = prize.ticketLabel ?? null;
    if (ticket === null) {
      return null;
    }
    if (prize.isOwnStore === false) {
      return t("ticketOtherStore", { ticket });
    }
    return t("ticketOwnStore", { ticket });
  };
};
