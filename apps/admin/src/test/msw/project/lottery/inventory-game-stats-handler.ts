import { HttpResponse } from "msw";

import type { LotteryInventoryBookFieldsFragment } from "@repo/graphql";

import { api } from "../../server";
import { inventoryOrgs } from "./inventory-fixtures";

/**
 * 依遊戲統計的假 api(`LotteryInventoryGameStats`):每款遊戲的剩餘(本上的剩餘)、總張數、面額金額;
 * 批購成本 = 面額 × 92%(`canShowCost` 才給;同 api 沒有 show-cost 回 null)。分店名稱固定中山店。
 */
export const gameStatsHandler = (
  books: readonly LotteryInventoryBookFieldsFragment[],
  canShowCost: boolean,
) =>
  api.query("LotteryInventoryGameStats", () => {
    const perGame = new Map<
      string,
      {
        gameId: string;
        gameCode: string;
        gameName: string;
        unitPrice: number;
        bookCount: number;
        remaining: number;
        total: number;
      }
    >();
    for (const book of books) {
      if (book.remainingCount <= 0) {
        continue;
      }
      const row = perGame.get(book.gameId) ?? {
        gameId: book.gameId,
        gameCode: book.gameCode,
        gameName: book.gameName,
        unitPrice: book.unitPrice,
        bookCount: 0,
        remaining: 0,
        total: 0,
      };
      row.bookCount += 1;
      row.remaining += book.remainingCount;
      row.total += book.totalCount;
      perGame.set(book.gameId, row);
    }
    const items = [...perGame.values()]
      .toSorted((a, b) => a.gameCode.localeCompare(b.gameCode))
      .map((row) => ({
        __typename: "LotteryInventoryGameStatsRow" as const,
        ...row,
        faceAmount: row.remaining * row.unitPrice,
        cost: canShowCost
          ? Math.round(row.remaining * row.unitPrice * 0.92)
          : null,
      }));
    const sum = (pick: (row: (typeof items)[number]) => number) =>
      items.reduce((total, row) => total + pick(row), 0);
    return HttpResponse.json({
      data: {
        lotteryInventoryGameStats: {
          orgName: inventoryOrgs.storeA.name,
          items,
          remaining: sum((row) => row.remaining),
          total: sum((row) => row.total),
          faceAmount: sum((row) => row.faceAmount),
          cost: canShowCost ? sum((row) => row.cost ?? 0) : null,
        },
      },
    });
  });
