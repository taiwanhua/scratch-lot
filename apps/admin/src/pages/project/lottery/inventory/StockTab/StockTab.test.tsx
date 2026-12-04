import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import {
  inventoryBook,
  inventoryGames,
  inventoryOrgs,
} from "@/test/msw/project/lottery/inventory-fixtures";

import { renderInventory } from "../inventory-test-support";

const holding = (
  org: { id: string; name: string },
  count: number,
  saleEligibility: string,
  stockedDays: number | null,
) => ({
  __typename: "LotteryInventoryHolding" as const,
  org: { __typename: "LotteryInventoryRef" as const, ...org },
  count,
  saleEligibility,
  stockedDays,
});

/** 停售日、已入庫天數、批購資料、合格銷售各一種情況(Figma IN-01-4)。 */
const books = () => [
  inventoryBook({
    id: "b-expiring",
    bookNo: "0071001",
    discontinuedState: "expiring",
    daysToDiscontinued: 16,
    holdings: [holding(inventoryOrgs.storeA, 100, "qualified", 15)],
  }),
  inventoryBook(
    {
      id: "b-split",
      bookNo: "0071002",
      discontinuedState: "expired",
      daysToDiscontinued: -2,
      holdings: [
        holding(inventoryOrgs.storeA, 70, "unqualified", 3),
        holding(inventoryOrgs.storeB, 30, "unknown", 10),
      ],
    },
    inventoryGames[1],
  ),
  // 期初建檔有填批購甲類與批購日 → 照常顯示
  inventoryBook({
    id: "b-opening-filled",
    bookNo: "0071003",
    source: "opening",
    purchasedAt: "2026-09-30T16:00:00.000Z",
    purchaseDealer: {
      __typename: "LotteryInventoryRef",
      id: "d-2",
      name: "林大同 #22223333",
    },
  }),
  // 期初建檔沒填 → 導入前既有;售完 → 已入庫天數、合格銷售都是 —
  inventoryBook({
    id: "b-opening-empty",
    bookNo: "0071004",
    source: "opening",
    purchasedAt: null,
    purchaseDealer: null,
    holdings: [],
  }),
];

const rowOf = async (bookNo: string) =>
  screen.findByRole("row", { name: new RegExp(bookNo) });

/**
 * 庫存列表的新欄位(2026-12 客戶回饋;專案規格 7.3):停售日標籤、已入庫天數(逐店)、期初建檔的批購資料、
 * 合格銷售(逐店),以及合格銷售 / 停售日的篩選。
 */
describe("庫存列表:停售日、已入庫天數、批購資料、合格銷售", () => {
  it("停售日帶標籤;已入庫天數與合格銷售逐店列,售完是 —", async () => {
    renderInventory({ world: { books: books() } });
    const expiring = await rowOf("071001");
    expect(
      within(expiring).getByText("即將停售 · 剩 16 天"),
    ).toBeInTheDocument();
    expect(within(expiring).getByText("15 天")).toBeInTheDocument();
    expect(within(expiring).getByText("合格")).toBeInTheDocument();

    const split = await rowOf("071002");
    expect(within(split).getByText("已過停售日")).toBeInTheDocument();
    expect(within(split).getByText("3 天")).toBeInTheDocument();
    expect(within(split).getByText("10 天")).toBeInTheDocument();
    expect(within(split).getByText("不合格")).toBeInTheDocument();
    expect(within(split).getByText("不確定")).toBeInTheDocument();
    expect(within(split).getAllByText("新竹店")).toHaveLength(2);

    const empty = await rowOf("071004");
    expect(within(empty).getAllByText("導入前既有")).toHaveLength(2);
    expect(within(empty).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(within(empty).queryByText("合格")).not.toBeInTheDocument();
  });

  it("期初建檔有填批購甲類、批購日就照常顯示(不再一律寫導入前既有)", async () => {
    renderInventory({ world: { books: books() } });
    const filled = await rowOf("071003");
    expect(within(filled).getByText("林大同 #22223333")).toBeInTheDocument();
    expect(within(filled).queryByText("導入前既有")).not.toBeInTheDocument();
  });

  it("篩選合格銷售、停售日", async () => {
    const { user } = renderInventory({ world: { books: books() } });
    await rowOf("071001");
    await user.click(screen.getByRole("combobox", { name: "合格銷售" }));
    await user.click(await screen.findByRole("option", { name: "不確定" }));
    await waitFor(() => {
      expect(screen.queryByText("071001")).not.toBeInTheDocument();
    });
    expect(screen.getByText("071002")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "合格銷售" }));
    await user.click(await screen.findByRole("option", { name: "全部" }));
    await user.click(screen.getByRole("combobox", { name: "停售日" }));
    await user.click(
      await screen.findByRole("option", { name: "30 天內停售" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("071002")).not.toBeInTheDocument();
    });
    expect(screen.getByText("071001")).toBeInTheDocument();
  });
});
