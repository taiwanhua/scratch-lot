import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  displayBookNo,
  formatTicketNo,
  formatTicketRanges,
} from "@repo/domain/project/lottery";
import { LOTTERY_FIELD_CATEGORY_KEYS } from "@repo/domain/project/lottery-fields";
import {
  type LotteryInventoryBookDetailFieldsFragment,
  type LotteryInventoryTicketFieldsFragment,
  useSkipLotteryNotPurchasedTicketsMutation,
} from "@repo/graphql";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { ReasonFields } from "@/components/project/lottery/ReasonFields/ReasonFields";
import {
  EMPTY_REASON,
  type ReasonValue,
  missingReasonFields,
  reasonInputOf,
} from "@/components/project/lottery/ReasonFields/reason-value";
import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import { inventoryErrorOf } from "@/lib/project/lottery/inventory-error";

export interface SkipNotPurchasedDialogProps {
  detail: LotteryInventoryBookDetailFieldsFragment;
  /** 選到的未進貨張 */
  tickets: readonly LotteryInventoryTicketFieldsFragment[];
  onClose: () => void;
  onSkipped: () => void;
}

/**
 * 改成跳號(2026-12 客戶回饋 M-4;`inventory.mark-skipped`):零散本的「未進貨」張其實是這本沒有的號碼,
 * 改成跳號;本的迄號往後加同樣張數(多出來的號碼是未進貨)。原因必填(欄位管理「更正跳號原因」)。
 * 寫「改成跳號」事件。手機全螢幕。
 */
export const SkipNotPurchasedDialog = ({
  detail,
  tickets,
  onClose,
  onSkipped,
}: SkipNotPurchasedDialogProps) => {
  const t = useTranslations("admin.lotteryInventory");
  const { session } = useSession();
  const queryClient = useQueryClient();
  const isMobile = useBreakpointDown("sm");
  const { book } = detail;
  const [reason, setReason] = useState<ReasonValue>(EMPTY_REASON);
  const [invalid, setInvalid] = useState<string[]>([]);
  const lastTicketNo = Math.max(
    0,
    ...detail.tickets.map((ticket) => Number(ticket.ticketNo)),
  );
  const skip = useSkipLotteryNotPurchasedTicketsMutation(
    session.client,
    useMutationFeedback({
      success: t("skipNotPurchased.success", { count: tickets.length }),
      error: (error) => t(`errors.${inventoryErrorOf(error).code}`),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ["LotteryInventoryBook"],
        });
        void queryClient.invalidateQueries({
          queryKey: ["LotteryInventoryBooks"],
        });
        onSkipped();
        onClose();
      },
      onError: (error) => {
        setInvalid(inventoryErrorOf(error).fields ?? []);
      },
    }),
  );
  const submit = () => {
    const missing = missingReasonFields(reason);
    setInvalid(missing);
    if (missing.length > 0) {
      return;
    }
    skip.mutate({
      input: {
        bookId: book.id,
        tickets: tickets.map((ticket) => ({
          ticketId: ticket.id,
          version: ticket.version,
        })),
        ...reasonInputOf(reason),
      },
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      fullScreen={isMobile}
      maxWidth="sm"
      title={
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <span>{t("skipNotPurchased.title")}</span>
          <Typography variant="body2" component="span">
            {book.gameCode} · {displayBookNo(book.bookNo)}
          </Typography>
        </Stack>
      }
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={skip.isPending} onClick={submit}>
            {t("skipNotPurchased.submit")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        <Typography variant="body1">
          {t("skipNotPurchased.selected", {
            count: tickets.length,
            ranges: formatTicketRanges(
              tickets.map((ticket) => ticket.ticketNo),
            ),
          })}
        </Typography>
        <Typography variant="body2" color="textSecondary">
          {t("skipNotPurchased.hint", {
            count: tickets.length,
            from: formatTicketNo(lastTicketNo + 1),
            to: formatTicketNo(lastTicketNo + tickets.length),
          })}
        </Typography>
        <ReasonFields
          categoryKey={LOTTERY_FIELD_CATEGORY_KEYS.skipCorrectionReason}
          label={t("skipNotPurchased.reason")}
          value={reason}
          onChange={setReason}
          invalid={invalid}
        />
      </Stack>
    </Dialog>
  );
};

/** 開著 [改成跳號] 時才畫對話框。 */
export const SkipNotPurchasedSlot = ({
  open,
  ...props
}: SkipNotPurchasedDialogProps & { open: boolean }) =>
  open ? <SkipNotPurchasedDialog {...props} /> : null;
