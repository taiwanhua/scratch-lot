import type { ReactNode } from "react";

import { Box } from "@repo/ui/box";
import { Card } from "@repo/ui/card";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

export interface BoardBookCardProps {
  /** 標題(例「5164 發大財」) */
  title: string;
  /** 面額(例「200 元」) */
  priceText: string;
  /** 第二行(例「本號 056527 · 今日售出 12」) */
  metaText: string;
  /** 剩餘那一行(例「剩 35 / 100」) */
  remainingText: string;
  remaining: number;
  total: number;
  /** 剩很少的提示字;不需要提示 = null */
  lowStockLabel: string | null;
  /** 剩餘旁的小字「約」(張數店:逐本剩餘是估算;Figma `Estimate`);不給 = 不顯示 */
  estimateLabel?: string | null;
  /** 左側色條(遊戲設定的顏色;沒設 = 灰) */
  stripeColor: string;
  /** 點卡片(展開由之後的功能接上;不給 = 不能點) */
  onClick?: () => void;
  /** 展開中(主色框;規格 6.2) */
  expanded?: boolean;
  /**
   * 第三行左邊:批購甲類(例「陳志明 #12345678」「導入前既有」「(看不到)」);和 `dealerTag` 都不給 = 沒有這一行。
   * 這一行固定高度、過長截斷,所有卡片一樣高(Figma ST-01-D 1068:82825)
   */
  dealerText?: string | null;
  /** 第三行右邊的標籤(合格銷售) */
  dealerTag?: ReactNode;
}

/**
 * 看板卡片 = 某本 × 某收銀點的檯面(專案規格 6.2;Figma `Draft/BoardBookCard` 64:558):左側色條用遊戲顏色、
 * 遊戲與面額、本號與今日售出、批購甲類與合格銷售(固定高度一行)、剩餘進度條與「剩 N / 總數」、剩很少的提示。
 * 文字一律由使用處傳入。
 */
export const BoardBookCard = ({
  title,
  priceText,
  metaText,
  remainingText,
  remaining,
  total,
  lowStockLabel,
  estimateLabel = null,
  stripeColor,
  onClick,
  expanded = false,
  dealerText = null,
  dealerTag = null,
}: BoardBookCardProps) => {
  const ratio = total > 0 ? Math.min(1, remaining / total) : 0;
  return (
    <Card
      variant="outlined"
      component={onClick === undefined ? "div" : "button"}
      onClick={onClick}
      aria-expanded={onClick === undefined ? undefined : expanded}
      sx={{
        position: "relative",
        ...(expanded && { borderColor: "primary.main", borderWidth: 2 }),
        p: 2,
        pl: 2.5,
        textAlign: "left",
        width: "100%",
        height: "100%",
        cursor: onClick === undefined ? "default" : "pointer",
        font: "inherit",
        "&::before": {
          content: '""',
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 4,
          bgcolor: stripeColor,
        },
      }}
    >
      <Stack
        direction="row"
        sx={{ justifyContent: "space-between", alignItems: "baseline", gap: 1 }}
      >
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }} noWrap>
          {title}
        </Typography>
        <Typography variant="body2" color="textSecondary" noWrap>
          {priceText}
        </Typography>
      </Stack>
      <Typography variant="body2" color="textSecondary" noWrap>
        {metaText}
      </Typography>
      {dealerText === null && dealerTag === null ? null : (
        <Stack
          direction="row"
          sx={{
            mt: 0.5,
            height: 24,
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            minWidth: 0,
          }}
        >
          <Typography
            variant="body2"
            color="textSecondary"
            noWrap
            sx={{ minWidth: 0 }}
          >
            {dealerText}
          </Typography>
          {dealerTag}
        </Stack>
      )}
      <Box
        role="presentation"
        sx={{
          mt: 1,
          height: 6,
          borderRadius: 3,
          bgcolor: "grey.200",
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            height: "100%",
            width: `${String(Math.round(ratio * 100))}%`,
            bgcolor: lowStockLabel === null ? "primary.main" : "error.main",
          }}
        />
      </Box>
      <Stack
        direction="row"
        sx={{ mt: 1, justifyContent: "space-between", alignItems: "center" }}
      >
        <Typography variant="body1">
          {remainingText}
          {estimateLabel === null ? null : (
            <Typography
              component="span"
              variant="caption"
              color="textSecondary"
              sx={{ ml: 1 }}
            >
              {estimateLabel}
            </Typography>
          )}
        </Typography>
        {lowStockLabel === null ? null : (
          <Tag tone="error" label={lowStockLabel} />
        )}
      </Stack>
    </Card>
  );
};
