import { useTranslations } from "use-intl";

import { STORE_PERMISSIONS } from "@repo/domain/project/lottery";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { usePermissions } from "@/hooks/base/usePermissions";
import { useTemporalText } from "@/hooks/base/useTemporalText";

import type { RedemptionFlow } from "../redemption/useRedemptionFlow";
import { moneyText } from "../store-text";
import type { CheckoutWizard, CheckoutWizardData } from "./useCheckoutWizard";

export interface CheckoutRedemptionStepProps {
  wizard: CheckoutWizardData;
  flow: CheckoutWizard;
  redemption: RedemptionFlow;
}

/**
 * 張數店的兌獎合計(客戶回饋 2026-12;Figma CS-30a / CS-30b):台彩投注機的立即型遊戲兌獎金額總計(必填、
 * 要包含已刷條碼登記的),下面列「未逐張登記的兌獎」= 合計 − 已登記;小於已登記時欄位下方寫原因、[下一步] 停用。
 */
const DeclaredRedemptionTotal = ({
  wizard,
  flow,
}: Pick<CheckoutRedemptionStepProps, "wizard" | "flow">) => {
  const t = useTranslations("admin.lotteryStore.checkout.redemption");
  const registered = moneyText(wizard.redemptionTotal);
  const typed = flow.redemptionTotal.trim() !== "";
  let helper = t("declaredHelp", { registered });
  if (flow.redemptionProblem === "below_registered") {
    helper = t("declaredBelow", { registered });
  } else if (typed && flow.redemptionProblem !== null) {
    helper = t("declaredInvalid");
  }
  const unregistered = flow.expectedItems.find(
    (item) => item.kind === "unregistered_redemptions",
  );
  return (
    <Stack spacing={1}>
      <TextField
        label={t("declaredLabel")}
        required
        value={flow.redemptionTotal}
        error={typed && flow.redemptionProblem !== null}
        helperText={helper}
        slotProps={{ htmlInput: { inputMode: "numeric" } }}
        onChange={(event) => {
          flow.setRedemptionTotal(event.target.value);
        }}
      />
      {unregistered === undefined ? null : (
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <Typography variant="body2" color="textSecondary">
            {t("unregistered")}
          </Typography>
          <Typography variant="subtitle1">
            {moneyText(-unregistered.amount)}
          </Typography>
        </Stack>
      )}
    </Stack>
  );
};

/**
 * 交班精靈第 ② 步 兌獎(規格 6.9;Figma ST-17b;張數店另有兌獎合計 CS-30a / CS-30b):這一班的兌獎逐筆(時間、刮刮樂、金額)、合計、[補登兌獎]
 * (立即生效,和看板上的兌獎相同;之後取消精靈也不會退回);點一列開兌獎紀錄詳情。
 */
export const CheckoutRedemptionStep = ({
  wizard,
  flow,
  redemption,
}: CheckoutRedemptionStepProps) => {
  const t = useTranslations("admin.lotteryStore.checkout.redemption");
  const temporal = useTemporalText();
  const { hasPermission } = usePermissions();
  const expected = wizard.expected;
  const countStore = wizard.requiresRedemptionTotal;
  return (
    <Card sx={{ px: { xs: 2, sm: 3 }, py: 2.5 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography variant="subtitle1" sx={{ flex: 1 }}>
            {t(countStore ? "titleRegistered" : "title", {
              count: wizard.redemptions.length,
            })}
          </Typography>
          {hasPermission(STORE_PERMISSIONS.redeem) ? (
            <Button
              variant="outlined"
              size="small"
              onClick={() => {
                redemption.openRedeem({
                  orgId: wizard.shift.orgId,
                  shiftId: wizard.shift.id,
                  cashPointName: wizard.shift.cashPoint.name,
                  expectedCash: expected,
                });
              }}
            >
              {t("backfill")}
            </Button>
          ) : null}
          <Typography variant="caption" color="textSecondary">
            {t("immediate")}
          </Typography>
        </Stack>
        {wizard.redemptions.length === 0 ? (
          <Typography variant="body2" color="textSecondary">
            {t("empty")}
          </Typography>
        ) : (
          <Stack component="ul" sx={{ listStyle: "none", m: 0, p: 0 }}>
            {wizard.redemptions.map((row) => (
              <Box
                key={row.id}
                component="li"
                role="button"
                tabIndex={0}
                aria-label={t("rowAria", {
                  ticket: row.ticketLabel,
                  amount: moneyText(row.prizeAmount),
                })}
                onClick={() => {
                  redemption.openDetail(row.id);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    redemption.openDetail(row.id);
                  }
                }}
                sx={{
                  display: "flex",
                  gap: 2,
                  py: 1,
                  cursor: "pointer",
                  borderBottom: 1,
                  borderColor: "divider",
                }}
              >
                <Typography variant="body2" color="textSecondary">
                  {temporal(row.redeemedAt, "monthDayTime").split(" ").at(-1)}
                </Typography>
                <Typography variant="body2" sx={{ flex: 1 }}>
                  {row.ticketLabel}
                </Typography>
                <Typography variant="body1">
                  {moneyText(row.prizeAmount)}
                </Typography>
              </Box>
            ))}
          </Stack>
        )}
        <Stack direction="row" sx={{ justifyContent: "space-between" }}>
          <Typography variant="body2" color="textSecondary">
            {t(countStore ? "registeredTotal" : "total")}
          </Typography>
          <Typography variant="subtitle1">
            {moneyText(wizard.redemptionTotal)}
          </Typography>
        </Stack>
        {countStore ? (
          <DeclaredRedemptionTotal wizard={wizard} flow={flow} />
        ) : null}
        <Typography variant="caption" color="textSecondary">
          {t(countStore ? "countHint" : "hint")}
        </Typography>
      </Stack>
    </Card>
  );
};
