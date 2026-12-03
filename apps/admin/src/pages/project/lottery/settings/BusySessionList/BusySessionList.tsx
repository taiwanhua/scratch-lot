import { useState } from "react";
import { useTranslations } from "use-intl";

import { STORE_PERMISSIONS } from "@repo/domain/project/lottery";
import {
  type LotteryCountModeChangeCheckQuery,
  useEndLotteryStocktakeSessionMutation,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { usePermissions } from "@/hooks/base/usePermissions";
import { useSession } from "@/hooks/base/useSession";
import { useTemporalText } from "@/hooks/base/useTemporalText";

type BusyStore =
  LotteryCountModeChangeCheckQuery["lotteryCountModeChangeCheck"]["busyStores"][number];
type BusySession = BusyStore["sessions"][number];

export interface BusySessionListProps {
  busyStores: readonly BusyStore[];
  /** 結束一筆之後重新檢查(擋下的原因可能沒了,就能存) */
  onEnded: () => void;
}

/**
 * 擋住改盤點制度的盤點中登記(規格 9.1、8.5a):每一筆寫出分店、範圍(交班盤點 · 店內櫃台)、誰、幾點開始、
 * 剩幾分鐘自動結束。有 `store.edit`(店長、總部)的人旁邊有 [結束這個盤點],確認後解除登記(進度保留,
 * 本人回來仍可 [繼續];留稽核),再重新檢查。沒有權限只列出,不顯示按鈕。
 */
export const BusySessionList = ({
  busyStores,
  onEnded,
}: BusySessionListProps) => {
  const t = useTranslations("admin.lotterySettings.check");
  const ts = useTranslations("admin.lotteryStore.stocktake.session");
  const temporal = useTemporalText();
  const { session } = useSession();
  const { hasPermission } = usePermissions();
  const canEnd = hasPermission(STORE_PERMISSIONS.edit);
  const endMutation = useEndLotteryStocktakeSessionMutation(session.client);
  const [target, setTarget] = useState<{
    orgId: string;
    item: BusySession;
  } | null>(null);
  const [failed, setFailed] = useState(false);

  const rows = busyStores.flatMap((store) =>
    store.sessions.map((item) => ({ store, item })),
  );
  if (rows.length === 0) {
    return null;
  }
  const placeOf = (item: BusySession) =>
    item.wholeStore ? ts("wholeStore") : (item.cashPointName ?? "");
  const timeOf = (item: BusySession) =>
    temporal(item.startedAt, "monthDayTime").split(" ").at(-1) ?? "";

  return (
    <Stack spacing={1}>
      <Typography variant="body2" color="textSecondary">
        {t("busySessionsTitle")}
      </Typography>
      {rows.map(({ store, item }) => (
        <Stack
          key={`${store.orgId}-${item.sessionId}`}
          direction={{ xs: "column", sm: "row" }}
          spacing={1}
          sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}
        >
          <Typography variant="body2">
            {t("busySession", {
              org: store.orgName,
              scope: ts("scope", {
                type: ts(`types.${item.type}`),
                place: placeOf(item),
              }),
              name: item.byName,
              time: timeOf(item),
              minutes: item.minutesLeft,
            })}
          </Typography>
          {canEnd && (
            <Button
              variant="outlined"
              size="small"
              color="error"
              sx={{ flexShrink: 0 }}
              onClick={() => {
                setFailed(false);
                setTarget({ orgId: store.orgId, item });
              }}
            >
              {ts("end")}
            </Button>
          )}
        </Stack>
      ))}
      {failed && <Alert severity="error">{t("endFailed")}</Alert>}
      {target !== null && (
        <Dialog
          open
          onClose={() => {
            setTarget(null);
          }}
          title={ts("endTitle", { name: target.item.byName })}
          actions={
            <>
              <Button
                variant="text"
                onClick={() => {
                  setTarget(null);
                }}
              >
                {ts("cancel")}
              </Button>
              <Button
                color="error"
                disabled={endMutation.isPending}
                onClick={() => {
                  endMutation.mutate(
                    {
                      input: {
                        orgId: target.orgId,
                        sessionId: target.item.sessionId,
                      },
                    },
                    {
                      onSuccess: () => {
                        setTarget(null);
                        onEnded();
                      },
                      onError: () => {
                        setTarget(null);
                        setFailed(true);
                        onEnded();
                      },
                    },
                  );
                }}
              >
                {ts("end")}
              </Button>
            </>
          }
        >
          <Typography variant="body2">
            {ts("endBody", {
              name: target.item.byName,
              place: placeOf(target.item),
            })}
          </Typography>
        </Dialog>
      )}
    </Stack>
  );
};
