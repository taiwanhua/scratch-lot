import { STORE_PERMISSIONS } from "@repo/domain/project/lottery";
import type { LotteryStoreShiftFieldsFragment } from "@repo/graphql";

import type { CashPointHeaderAction } from "@/components/project/lottery/CashPointHeader/CashPointHeader";

import type { BoardDialog } from "./BoardDialogs";

/**
 * 本機收銀點標題列的現金按鈕(依權限,沒有權限不放):[投庫]、[出庫]、
 * [客戶代墊款 ▾](專案規格 10.5;Figma ST-12e / ST-12f:下拉選 客戶代墊款收回 / 支付客戶運動彩金)。
 */
export const cashActionsOf = ({
  shift,
  cashPointName,
  hasPermission,
  t,
  setDialog,
}: {
  shift: LotteryStoreShiftFieldsFragment;
  cashPointName: string;
  hasPermission: (key: string) => boolean;
  t: (key: string) => string;
  setDialog: (dialog: BoardDialog) => void;
}): CashPointHeaderAction[] => {
  const move = (kind: "deposit" | "withdraw"): CashPointHeaderAction => ({
    key: kind,
    label: kind === "deposit" ? t("header.deposit") : t("header.withdraw"),
    onClick: () => {
      setDialog({ kind, shift, cashPointName });
    },
  });
  return [
    ...(hasPermission(STORE_PERMISSIONS.deposit) ? [move("deposit")] : []),
    ...(hasPermission(STORE_PERMISSIONS.withdraw) ? [move("withdraw")] : []),
    ...(hasPermission(STORE_PERMISSIONS.customerCash)
      ? [
          {
            key: "customer-cash",
            label: t("header.customerCash"),
            menu: (["collect", "payout"] as const).map((kind) => ({
              key: kind,
              label: t(`customerCash.${kind}Title`),
              onClick: () => {
                setDialog({
                  kind: "customer",
                  customerKind: kind,
                  shift,
                  cashPointName,
                });
              },
            })),
          },
        ]
      : []),
  ];
};
