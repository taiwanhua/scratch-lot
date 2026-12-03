import { useTranslations } from "use-intl";

import { useLotteryInventoryGameStatsQuery } from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Table, type TableColumn } from "@repo/ui/table";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";

import { moneyText } from "../inventory-config";

export interface GameStatsDialogProps {
  /** 庫存分頁選的分店(含下層) */
  orgId: string;
  onClose: () => void;
}

interface StatsRow {
  key: string;
  game: string;
  remaining: number;
  total: number;
  faceAmount: number;
  cost: number | null;
  isTotal: boolean;
}

/**
 * 依遊戲統計(Figma IN-07 1068:21572 / 平板 1068:22345 / 手機全螢幕 1068:22609;專案規格 7.3):
 * 庫存分頁選的分店,每款遊戲的剩餘 / 總張數(剩餘扣待標註、總張數算整本;D4)、庫存金額(面額)、批購成本
 * (要 `inventory.show-cost`,沒有就不顯示那一欄)。合計放上方摘要與表格最後一列。
 */
export const GameStatsDialog = ({ orgId, onClose }: GameStatsDialogProps) => {
  const t = useTranslations("admin.lotteryInventory.gameStats");
  const { session } = useSession();
  const isMobile = useBreakpointDown("sm");
  const query = useLotteryInventoryGameStatsQuery(
    session.client,
    { input: { orgId } },
    { enabled: orgId !== "" },
  );
  const stats = query.data?.lotteryInventoryGameStats;
  const showCost = stats !== undefined && stats.cost !== null;

  const rows: StatsRow[] =
    stats === undefined
      ? []
      : [
          ...stats.items.map((item) => ({
            key: item.gameId,
            game: `${item.gameCode} ${item.gameName}`,
            remaining: item.remaining,
            total: item.total,
            faceAmount: item.faceAmount,
            cost: item.cost ?? null,
            isTotal: false,
          })),
          ...(stats.items.length === 0
            ? []
            : [
                {
                  key: "total",
                  game: t("totalRow"),
                  remaining: stats.remaining,
                  total: stats.total,
                  faceAmount: stats.faceAmount,
                  cost: stats.cost ?? null,
                  isTotal: true,
                },
              ]),
        ];

  const emphasized = (row: StatsRow, text: string) =>
    row.isTotal ? (
      <Typography variant="subtitle2" component="span">
        {text}
      </Typography>
    ) : (
      text
    );

  const columns: TableColumn<StatsRow>[] = [
    {
      key: "game",
      header: t("columns.game"),
      render: (row) => emphasized(row, row.game),
    },
    {
      key: "remaining",
      header: t("columns.remaining"),
      align: "right",
      render: (row) =>
        emphasized(
          row,
          t("remaining", { remaining: row.remaining, total: row.total }),
        ),
    },
    {
      key: "faceAmount",
      header: t("columns.faceAmount"),
      align: "right",
      render: (row) => emphasized(row, moneyText(row.faceAmount)),
    },
    ...(showCost
      ? [
          {
            key: "cost",
            header: t("columns.cost"),
            align: "right" as const,
            render: (row: StatsRow) =>
              emphasized(row, row.cost === null ? "" : moneyText(row.cost)),
          },
        ]
      : []),
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      fullScreen={isMobile}
      maxWidth="md"
      title={
        stats?.orgName == null
          ? t("title")
          : t("titleWithOrg", { org: stats.orgName })
      }
      actions={
        <Button variant="outlined" onClick={onClose}>
          {t("close")}
        </Button>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {stats === undefined ? null : (
          <Box sx={{ bgcolor: "action.hover", borderRadius: 1, p: 1.5 }}>
            <Typography variant="subtitle1">
              {t("summaryCount", { count: stats.remaining })}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {stats.cost == null
                ? t("summaryAmount", { amount: moneyText(stats.faceAmount) })
                : t("summaryAmountWithCost", {
                    amount: moneyText(stats.faceAmount),
                    cost: moneyText(stats.cost),
                  })}
            </Typography>
          </Box>
        )}
        <Table
          aria-label={t("listAria")}
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.key}
          isLoading={query.isLoading}
          emptyMessage={t("empty")}
          size="small"
        />
      </Stack>
    </Dialog>
  );
};
