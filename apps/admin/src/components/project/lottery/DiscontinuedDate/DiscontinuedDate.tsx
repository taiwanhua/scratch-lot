import {
  EXPIRY_STATE_TONES,
  type ExpiryState,
} from "@repo/domain/project/lottery";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

import { useTemporalText } from "@/hooks/base/useTemporalText";

import { useDiscontinuedLabel } from "./useDiscontinuedLabel";

export interface DiscontinuedDateProps {
  discontinuedAt: string | null | undefined;
  /** api 算好的停售日狀態(ok / expiring / expired;只有販售中的遊戲會標) */
  state: string;
  /** 距停售日幾天(即將停售的標籤用) */
  days: number | null | undefined;
  /** `stack`:日期下方掛標籤(表格,Figma MD-01-2 / IN-01-4);`inline`:標籤在日期前(手機卡片) */
  layout?: "stack" | "inline";
}

const isExpiryState = (value: string): value is ExpiryState =>
  value in EXPIRY_STATE_TONES;

/**
 * 停售日(遊戲列表、庫存列表、手機卡片共用;2026-12 客戶回饋 L1):日期 + 標籤,
 * 30 天內(含當天)「即將停售 · 剩 N 天」警告色、已過「已過停售日」錯誤色;色調與證照到期同一份(`EXPIRY_STATE_TONES`)。
 */
export const DiscontinuedDate = ({
  discontinuedAt,
  state,
  days,
  layout = "stack",
}: DiscontinuedDateProps) => {
  const temporal = useTemporalText();
  const labelOf = useDiscontinuedLabel();
  const label = labelOf(state, days);
  const date = discontinuedAt ? temporal(discontinuedAt, "date") : "—";
  const tag =
    label === null || !isExpiryState(state) ? null : (
      <Tag tone={EXPIRY_STATE_TONES[state]} label={label} />
    );
  if (layout === "inline") {
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        {tag}
        <Typography variant="body2" component="span">
          {date}
        </Typography>
      </Stack>
    );
  }
  return (
    <Stack spacing={0.5} sx={{ alignItems: "flex-start" }}>
      <span>{date}</span>
      {tag}
    </Stack>
  );
};
