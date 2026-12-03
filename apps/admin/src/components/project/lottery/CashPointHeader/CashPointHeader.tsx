import { type ReactNode, useState } from "react";

import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { IconButton } from "@repo/ui/icon-button";
import { HelpIcon } from "@repo/ui/icons";
import { Menu, MenuItem } from "@repo/ui/menu";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";
import { Tooltip } from "@repo/ui/tooltip";
import { Typography } from "@repo/ui/typography";

/** 標題列的一顆按鈕(依狀態與權限由使用處組好,沒有權限就不放進來)。 */
export interface CashPointHeaderAction {
  /** 同一列唯一(React key;測試以按鈕文字找) */
  key: string;
  label: string;
  /** 一般按鈕必填;下拉按鈕(`menu`)不用 */
  onClick?: () => void;
  /** `primary` = 主要動作(實心,例 [交班結帳] [開班]);`link` = 文字按鈕(例 [最近售出]);預設外框 */
  emphasis?: "primary" | "link";
  disabled?: boolean;
  /** 給了 = 下拉按鈕(例 [客戶代墊款 ▾]):按了展開選單,`onClick` 不用 */
  menu?: readonly { key: string; label: string; onClick: () => void }[];
}

/** 下拉按鈕:按了展開選單,選一項後關閉並執行。 */
const MenuAction = ({
  action,
  variant,
}: {
  action: CashPointHeaderAction;
  variant: "contained" | "outlined" | "text";
}) => {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        size="small"
        variant={variant}
        disabled={action.disabled}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          setAnchor(event.currentTarget);
        }}
      >
        {`${action.label} ▾`}
      </Button>
      <Menu
        open={anchor !== null}
        anchorEl={anchor}
        onClose={() => {
          setAnchor(null);
        }}
      >
        {(action.menu ?? []).map((item) => (
          <MenuItem
            key={item.key}
            onClick={() => {
              setAnchor(null);
              item.onClick();
            }}
          >
            {item.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
};

/** 標題列右側的一個數字(例「本班已售 42 張 / 8,400」「應有現金 12,350」)。 */
export interface CashPointHeaderStat {
  key: string;
  label: string;
  value: string;
  /** 標籤旁的說明圖示(hover / 點一下看說明;例:張數店「應有」的兌獎依據);不給 = 不顯示 */
  hint?: string;
}

export interface CashPointHeaderProps {
  name: string;
  /** 「本機」標籤的字;不是本機收銀點 = null(不顯示) */
  localLabel: string | null;
  /** 狀態標籤(開班中 / 未開班)的字與是否開班中(開班中綠、未開班灰) */
  statusLabel: string;
  isOpen: boolean;
  /** 名稱下方那一行(負責人 · 開班時間;未開班時上一班的資訊);沒有 = null */
  detail: ReactNode;
  /** 點負責人那一行(班次資訊);不給 = 不能點 */
  onDetailClick?: () => void;
  /** 負責人那一行的無障礙名稱(可以點時) */
  detailActionLabel?: string;
  stats: readonly CashPointHeaderStat[];
  /** 按鈕列(依序;同一收銀點的各功能各自追加,Spec #104 第 3 節第 9 批) */
  actions: readonly CashPointHeaderAction[];
  /** 狀態標籤後面的提醒標籤(例:全店重刷「這裡還沒刷遊戲 X」;張數店規格 13.2) */
  notices?: readonly string[];
}

/**
 * 收銀點標題列(專案規格 6.2;Figma `Draft/CashPointHeader` 64:512):名稱、本機 / 狀態標籤、負責人那一行、
 * 本班已售 / 應有現金、按鈕列。按鈕由使用處依狀態與權限組成 `actions`(之後的功能追加 [兌獎] [拆本]…),
 * 文字一律由使用處傳入;窄螢幕時數字與按鈕換到名稱下方、按鈕可換行。
 */
export const CashPointHeader = ({
  name,
  localLabel,
  statusLabel,
  isOpen,
  detail,
  onDetailClick,
  detailActionLabel,
  stats,
  actions,
  notices = [],
}: CashPointHeaderProps) => (
  <Card
    variant="outlined"
    sx={{
      px: 2,
      py: 1.5,
      display: "flex",
      flexDirection: { xs: "column", md: "row" },
      alignItems: { xs: "stretch", md: "center" },
      gap: { xs: 1.5, md: 3 },
    }}
  >
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="h6" component="h3" noWrap>
          {name}
        </Typography>
        {localLabel === null ? null : <Tag tone="primary" label={localLabel} />}
        <Tag tone={isOpen ? "success" : "grey"} label={statusLabel} />
        {notices.map((notice) => (
          <Tag key={notice} tone="warning" label={notice} />
        ))}
      </Stack>
      {detail === null ? null : (
        <Box
          component={onDetailClick === undefined ? "p" : "button"}
          aria-label={detailActionLabel}
          onClick={onDetailClick}
          sx={{
            display: "block",
            m: 0,
            p: 0,
            border: 0,
            background: "none",
            textAlign: "left",
            typography: "caption",
            color: "text.secondary",
            ...(onDetailClick === undefined
              ? {}
              : {
                  cursor: "pointer",
                  "&:hover": { textDecoration: "underline" },
                }),
          }}
        >
          {detail}
        </Box>
      )}
    </Box>
    {stats.length === 0 ? null : (
      <Stack direction="row" spacing={3}>
        {stats.map((stat) => (
          <Box key={stat.key}>
            <Stack direction="row" spacing={0.25} sx={{ alignItems: "center" }}>
              <Typography variant="caption" color="textSecondary">
                {stat.label}
              </Typography>
              {stat.hint === undefined ? null : (
                <Tooltip title={stat.hint}>
                  <IconButton
                    aria-label={stat.hint}
                    size="small"
                    sx={{ p: 0.25, color: "text.secondary" }}
                  >
                    <HelpIcon sx={{ fontSize: 14 }} />
                  </IconButton>
                </Tooltip>
              )}
            </Stack>
            <Typography variant="h6" sx={{ whiteSpace: "nowrap" }}>
              {stat.value}
            </Typography>
          </Box>
        ))}
      </Stack>
    )}
    {actions.length === 0 ? null : (
      <Stack
        direction="row"
        sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}
      >
        {actions.map((action) => {
          let variant: "contained" | "outlined" | "text" = "outlined";
          if (action.emphasis === "primary") {
            variant = "contained";
          } else if (action.emphasis === "link") {
            variant = "text";
          }
          return action.menu === undefined ? (
            <Button
              key={action.key}
              size="small"
              variant={variant}
              disabled={action.disabled}
              onClick={action.onClick}
            >
              {action.label}
            </Button>
          ) : (
            <MenuAction key={action.key} action={action} variant={variant} />
          );
        })}
      </Stack>
    )}
  </Card>
);
