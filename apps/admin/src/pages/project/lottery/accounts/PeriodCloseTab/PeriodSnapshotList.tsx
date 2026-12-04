import { useTranslations } from "use-intl";

import type { LotteryPeriodSnapshotFieldsFragment } from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useTemporalText } from "@/hooks/base/useTemporalText";

import { moneyText } from "../accounts-config";

type Snapshot = LotteryPeriodSnapshotFieldsFragment;

const Line = ({ label, value }: { label: string; value: string }) => (
  <Stack
    direction="row"
    spacing={2}
    sx={{ justifyContent: "space-between", alignItems: "baseline" }}
  >
    <Typography variant="body2" color="textSecondary">
      {label}
    </Typography>
    <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: "nowrap" }}>
      {value}
    </Typography>
  </Stack>
);

/**
 * 關帳快照(Figma AC-07「快照預覽」):每個帳戶月底餘額;每家分店 小金庫 / 抽屜;沒有被日結涵蓋計算的班數;
 * 月底跨月的班(抽屜不計)另列一行;客戶代墊款帳戶月底餘額(不是 0 的)。關帳彈窗與 [快照] 共用。
 */
export const PeriodSnapshotList = ({
  snapshot,
  title,
}: {
  snapshot: LotteryPeriodSnapshotFieldsFragment;
  title: string;
}) => {
  const t = useTranslations("admin.lotteryAccounts.periodClose.dialog");
  const tRenumber = useTranslations(
    "admin.lotteryAccounts.periodClose.renumber",
  );
  const temporal = useTemporalText();
  /** 補點編號一欄(張數店規格 13.2;Figma AC-07-2):「11/30 完成」/「未補點」/「未補點(估算)」;編號店「—」。 */
  const renumberText = (
    renumber: Snapshot["stores"][number]["renumber"] | null,
  ): string => {
    if (renumber == null || renumber.mode === "numbered") {
      return "—";
    }
    if (renumber.done && renumber.lastRenumberAt != null) {
      return tRenumber("snapshotDone", {
        date: temporal(renumber.lastRenumberAt, "monthDay"),
      });
    }
    return renumber.required
      ? tRenumber("snapshotMissing")
      : tRenumber("snapshotEstimated");
  };
  return (
    <Box
      component="section"
      aria-label={title}
      sx={{ bgcolor: "action.hover", borderRadius: 2, p: 2 }}
    >
      <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
        {title}
      </Typography>
      <Stack spacing={1}>
        {snapshot.bankAccounts.map((account) => (
          <Line
            key={account.accountId}
            label={t("bankBalance", { label: account.label })}
            value={moneyText(account.balance)}
          />
        ))}
        {snapshot.stores.map((store) => (
          <Stack key={store.orgId} spacing={1}>
            <Line
              label={t("storeCash", { store: store.name })}
              value={t("storeCashValue", {
                vault: moneyText(store.vault),
                drawers: moneyText(store.drawerTotal),
              })}
            />
            {store.drawers
              .filter((drawer) => drawer.spanningShiftLabel != null)
              .map((drawer) => (
                <Typography
                  key={drawer.cashPointId}
                  variant="caption"
                  color="textSecondary"
                >
                  {t("spanning", {
                    store: store.name,
                    cashPoint: drawer.name,
                    shift: drawer.spanningShiftLabel ?? "",
                  })}
                </Typography>
              ))}
            <Line
              label={tRenumber("snapshotLabel", { store: store.name })}
              value={renumberText(store.renumber ?? null)}
            />
            {store.uncoveredShifts.length > 0 && (
              <Line
                label={t("uncovered", { store: store.name })}
                value={t("uncoveredValue", {
                  count: store.uncoveredShifts.length,
                })}
              />
            )}
          </Stack>
        ))}
        {/* 客戶代墊款(專案規格 10.5、L-1):月底餘額不是 0 的帳戶;正 = 客戶欠店、負 = 店欠客戶 */}
        {snapshot.customerAdvances
          .filter((account) => account.balance !== 0)
          .map((account) => (
            <Line
              key={account.accountId}
              label={t("customerAdvance", { name: account.name })}
              value={moneyText(account.balance)}
            />
          ))}
        {/* 銀未兌(客戶回饋 2026-12 B9):月底還沒領獎的筆數與給客戶的金額;舊快照沒有這一項 → 0 */}
        <Line
          label={t("unredeemedPrizes")}
          value={t("unredeemedPrizesValue", {
            count: snapshot.unredeemedPrizes.count,
            amount: moneyText(snapshot.unredeemedPrizes.amount),
          })}
        />
      </Stack>
    </Box>
  );
};
