import type { ReactNode } from "react";

import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

interface Holding {
  org: { id: string; name: string };
}

export interface StockHoldingsCellProps<T extends Holding> {
  holdings: readonly T[];
  /** 沒有持有分店(售完、已批售)時顯示的字 */
  empty: string;
  render: (holding: T) => ReactNode;
}

/**
 * 庫存列表逐店的欄位(已入庫天數、合格銷售):只有一家店直接顯示;拆開在多家店時每家一行「台北 [值]」
 * (看全部分店時逐店列,D3 / E3)。
 */
export const StockHoldingsCell = <T extends Holding>({
  holdings,
  empty,
  render,
}: StockHoldingsCellProps<T>) => {
  if (holdings.length === 0) {
    return <>{empty}</>;
  }
  const showName = holdings.length > 1;
  return (
    <Stack spacing={0.5}>
      {holdings.map((holding) => (
        <Stack
          key={holding.org.id}
          direction="row"
          spacing={1}
          sx={{ alignItems: "center" }}
        >
          {showName && (
            <Typography variant="body2" component="span" noWrap>
              {holding.org.name}
            </Typography>
          )}
          {render(holding)}
        </Stack>
      ))}
    </Stack>
  );
};
