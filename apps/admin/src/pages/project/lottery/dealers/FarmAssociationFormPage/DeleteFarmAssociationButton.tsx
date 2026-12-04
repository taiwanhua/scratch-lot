import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type LotteryFarmAssociationFieldsFragment,
  useDeleteLotteryFarmAssociationMutation,
} from "@repo/graphql";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { Typography } from "@repo/ui/typography";

import { useCloseItemTabs } from "@/hooks/base/useCloseItemTabs";
import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";

import { dealersErrorKey, dealersErrorOf } from "../dealers-error";
import { farmAssociationNameOf } from "../farm-association-labels";
import type { DealersAccess } from "../useDealersAccess";
import { useInvalidateDealers } from "../useInvalidateDealers";

export interface DeleteFarmAssociationButtonProps {
  association: LotteryFarmAssociationFieldsFragment;
  access: DealersAccess;
}

/**
 * 編輯頁動作列左側的 [刪除](Figma DE-14):確認後刪除;有甲類綁定時 api 擋下,
 * 提示「…已有甲類綁定,不能刪除;不再往來請把狀態改成停用」。
 */
export const DeleteFarmAssociationButton = ({
  association,
  access,
}: DeleteFarmAssociationButtonProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const tErrors = useTranslations("admin.lotteryDealers.errors");
  const { session } = useSession();
  const closeItemTabs = useCloseItemTabs();
  const invalidate = useInvalidateDealers();
  const [isConfirming, setConfirming] = useState(false);
  const name = farmAssociationNameOf(association, t("farm.unnamed"));
  const remove = useDeleteLotteryFarmAssociationMutation(
    session.client,
    useMutationFeedback({
      success: t("farm.feedback.deleteSuccess"),
      error: (error) =>
        tErrors(dealersErrorKey(dealersErrorOf(error)), { name }),
      onSuccess: () => {
        closeItemTabs({
          pageRoutes: [
            access.routes.farmAssociationView,
            access.routes.farmAssociationEdit,
          ],
          id: association.id,
          listRoute: access.routes.list,
        });
        void invalidate();
      },
    }),
  );

  return (
    <>
      <Button
        variant="text"
        color="error"
        disabled={remove.isPending}
        onClick={() => {
          setConfirming(true);
        }}
      >
        {t("farm.delete.action")}
      </Button>
      {isConfirming && (
        <Dialog
          open
          maxWidth="xs"
          title={t("farm.delete.title")}
          onClose={() => {
            setConfirming(false);
          }}
          actions={
            <>
              <Button
                variant="text"
                onClick={() => {
                  setConfirming(false);
                }}
              >
                {t("actions.cancel")}
              </Button>
              <Button
                color="error"
                onClick={() => {
                  setConfirming(false);
                  remove.mutate({ input: { id: association.id } });
                }}
              >
                {t("farm.delete.action")}
              </Button>
            </>
          }
        >
          <Typography variant="body2">
            {t("farm.delete.body", { name })}
          </Typography>
        </Dialog>
      )}
    </>
  );
};
