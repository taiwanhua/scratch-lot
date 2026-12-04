import { beforeEach, describe, expect, it } from "@jest/globals";
import { screen, within } from "@testing-library/react";

import { sampleStoreBoard } from "@/test/msw/project/lottery/store-fixtures";

import { renderStore } from "../store-test-support";

/** 店內櫃台的四本:有甲類合格、期初沒填(不確定)、看不到的甲類(不合格)、照預設。 */
const board = () => {
  const base = sampleStoreBoard();
  return {
    ...base,
    cashPoints: base.cashPoints.map((point) =>
      point.id === "cp-counter"
        ? {
            ...point,
            books: point.books.map((book) => {
              if (book.bookId === "b-2") {
                return {
                  ...book,
                  purchaseDealerName: null,
                  saleEligibility: "unknown",
                };
              }
              if (book.bookId === "b-3") {
                return {
                  ...book,
                  purchaseDealerName: "",
                  saleEligibility: "unqualified",
                };
              }
              return book;
            }),
          }
        : point,
    ),
  };
};

/** 卡片所在的 Card(以遊戲標題找)。 */
const cardOf = (title: string): HTMLElement => {
  const card = screen
    .getAllByText(title)[0]
    ?.closest<HTMLElement>(".MuiCard-root");
  if (card == null) {
    throw new Error(`找不到卡片:${title}`);
  }
  return card;
};

/**
 * 看板卡片的批購甲類與合格銷售(2026-12 客戶回饋;Figma ST-01-D 1068:82825):固定高度一行,
 * 甲類姓名(沒有 = 導入前既有、看不到 =「(看不到)」)+ 這家店的合格銷售標籤。
 */
describe("看板卡片:批購甲類與合格銷售", () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
  });

  it("有甲類寫姓名、期初沒填寫導入前既有、看不到的甲類寫(看不到);右邊合格銷售標籤", async () => {
    renderStore({ world: { board: board() } });
    await screen.findByText("5150 好運旺旺");
    const named = cardOf("5150 好運旺旺");
    expect(within(named).getByText("陳志明 #12345678")).toBeInTheDocument();
    expect(within(named).getByText("合格")).toBeInTheDocument();

    const preExisting = cardOf("5201 金好運");
    expect(within(preExisting).getByText("導入前既有")).toBeInTheDocument();
    expect(within(preExisting).getByText("不確定")).toBeInTheDocument();

    const hidden = cardOf("5198 鼠來寶");
    expect(within(hidden).getByText("(看不到)")).toBeInTheDocument();
    expect(within(hidden).getByText("不合格")).toBeInTheDocument();
  });
});
