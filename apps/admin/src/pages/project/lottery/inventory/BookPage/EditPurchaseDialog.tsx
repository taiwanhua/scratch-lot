import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import { displayBookNo } from "@repo/domain/project/lottery";
import {
  type LotteryInventoryBookDetailFieldsFragment,
  useUpdateLotteryOpeningBookPurchaseMutation,
} from "@repo/graphql";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import {
  localDayInstantOf,
  localDayTextOf,
} from "@/lib/base/form-engine/local-day";
import { inventoryErrorOf } from "@/lib/project/lottery/inventory-error";

import {
  PurchaseInfoFields,
  type PurchaseInfoValue,
} from "../PurchaseInfoFields/PurchaseInfoFields";

export interface EditPurchaseDialogProps {
  book: LotteryInventoryBookDetailFieldsFragment["book"];
  onClose: () => void;
}

/**
 * 編輯批購資料(Figma IN-04-6 1068:24089;期初建檔規格 5.3;`inventory.opening`,只有期初建檔的本):
 * 改這本記錄的批購甲類與批購日(都可清空)。不更新甲類的「最近一次批購日」、不列入甲類的批購紀錄;api 留稽核。
 * 手機全螢幕。
 */
export const EditPurchaseDialog = ({
  book,
  onClose,
}: EditPurchaseDialogProps) => {
  const t = useTranslations("admin.lotteryInventory");
  const { session } = useSession();
  const queryClient = useQueryClient();
  const isMobile = useBreakpointDown("sm");
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const [value, setValue] = useState<PurchaseInfoValue>({
    dealerId: book.purchaseDealer?.id ?? "",
    purchasedAt: localDayTextOf(book.purchasedAt, timezone) ?? "",
  });
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const save = useUpdateLotteryOpeningBookPurchaseMutation(
    session.client,
    useMutationFeedback({
      success: t("editPurchase.success"),
      error: (error) => t(`errors.${inventoryErrorOf(error).code}`),
      onSuccess: () => {
        void queryClient.invalidateQueries({
          queryKey: ["LotteryInventoryBook"],
        });
        void queryClient.invalidateQueries({
          queryKey: ["LotteryInventoryBooks"],
        });
        onClose();
      },
      onError: (error) => {
        setInvalid(inventoryErrorOf(error).fields ?? []);
      },
    }),
  );
  const submit = () => {
    setInvalid([]);
    save.mutate({
      input: {
        bookId: book.id,
        purchaseDealerId: value.dealerId === "" ? null : value.dealerId,
        purchasedAt: localDayInstantOf(value.purchasedAt, timezone),
      },
    });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      fullScreen={isMobile}
      maxWidth="xs"
      title={
        <Stack direction="row" sx={{ justifyContent: "space-between", gap: 2 }}>
          <span>{t("editPurchase.title")}</span>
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
          <Button disabled={save.isPending} onClick={submit}>
            {t("editPurchase.save")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        <PurchaseInfoFields
          value={value}
          onChange={setValue}
          current={book.purchaseDealer ?? null}
          errors={{
            dealer: invalid.includes("purchaseDealerId")
              ? t("editPurchase.dealerInvalid")
              : null,
            purchasedAt: invalid.includes("purchasedAt")
              ? t("editPurchase.dateInvalid")
              : null,
          }}
        />
        <Typography variant="body2" color="textSecondary">
          {t("editPurchase.hint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
