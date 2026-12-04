import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { INVENTORY_PERMISSIONS as P } from "@repo/domain/project/lottery";

import {
  ALL_INVENTORY_PERMISSIONS,
  sampleBookDetail,
} from "@/test/msw/project/lottery/inventory-fixtures";

import { renderInventory } from "../inventory-test-support";

const BOOK = "/inventory/book-page/b-056527";
const TITLE = "5164 發大財 · 本號 056527";

/** 本 056527 改成期初建檔的本,批購甲類 / 批購日照給的值。 */
const openingDetail = (
  purchaseDealer: { id: string; name: string } | null,
  purchasedAt: string | null,
) => {
  const base = sampleBookDetail();
  return {
    ...base,
    book: {
      ...base.book,
      source: "opening",
      openingAt: "2026-11-25T01:12:00.000Z",
      openedBy: {
        __typename: "LotteryInventoryRef" as const,
        id: "u-1",
        name: "王店長",
      },
      purchaseDealer:
        purchaseDealer === null
          ? null
          : { __typename: "LotteryInventoryRef" as const, ...purchaseDealer },
      purchasedAt,
    },
    sources: [],
  };
};

const withOpening = [...ALL_INVENTORY_PERMISSIONS, P.opening];

/**
 * 本的詳情:[編輯批購資料](Figma IN-04-6;期初建檔規格 5.3):期初建檔的本、有 `inventory.opening` 才有;
 * 來源卡列批購甲類與批購日(沒填 = 導入前既有)。
 */
describe("本的詳情:編輯批購資料", () => {
  it("沒填的期初本:來源卡寫導入前既有;補填甲類與批購日 → 送出", async () => {
    const { user, opening } = renderInventory({
      path: BOOK,
      permissions: withOpening,
      world: { details: [openingDetail(null, null)] },
    });
    await screen.findByRole("heading", { name: TITLE });
    expect(screen.getAllByText("導入前既有")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "編輯批購資料" }));
    const dialog = await screen.findByRole("dialog", {
      name: /^編輯批購資料/,
    });
    expect(
      within(dialog).getByText(/不會更新甲類的「最近一次批購日」/),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("combobox", { name: "批購甲類(選填)" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "陳志明 #12345678" }),
    );
    await user.click(within(dialog).getByRole("group", { name: /^批購日/ }));
    await user.keyboard("20261101");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(opening.inputs.purchase).toHaveLength(1);
    });
    expect(opening.inputs.purchase[0]).toEqual({
      bookId: "b-056527",
      purchaseDealerId: "d-1",
      purchasedAt: "2026-10-31T16:00:00.000Z",
    });
  });

  it("看不到的甲類:選單列「(看不到)」、沿用照樣送出", async () => {
    const { user, opening } = renderInventory({
      path: BOOK,
      permissions: withOpening,
      world: {
        details: [
          openingDetail(
            { id: "d-hidden", name: "" },
            "2026-10-31T16:00:00.000Z",
          ),
        ],
      },
    });
    await screen.findByRole("heading", { name: TITLE });
    await user.click(screen.getByRole("button", { name: "編輯批購資料" }));
    const dialog = await screen.findByRole("dialog", {
      name: /^編輯批購資料/,
    });
    expect(
      within(dialog).getByRole("combobox", { name: "批購甲類(選填)" }),
    ).toHaveTextContent("(看不到)");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(opening.inputs.purchase).toHaveLength(1);
    });
    expect(opening.inputs.purchase[0]).toMatchObject({
      purchaseDealerId: "d-hidden",
      purchasedAt: "2026-10-31T16:00:00.000Z",
    });
  });

  it("沒有 inventory.opening、或進貨的本:沒有 [編輯批購資料]", async () => {
    renderInventory({
      path: BOOK,
      permissions: ALL_INVENTORY_PERMISSIONS.filter((key) => key !== P.opening),
      world: { details: [openingDetail(null, null)] },
    });
    await screen.findByRole("heading", { name: TITLE });
    expect(
      screen.queryByRole("button", { name: "編輯批購資料" }),
    ).not.toBeInTheDocument();
  });

  it("進貨的本:沒有 [編輯批購資料]", async () => {
    renderInventory({
      path: BOOK,
      permissions: withOpening,
      world: { details: [sampleBookDetail()] },
    });
    await screen.findByRole("heading", { name: TITLE });
    expect(
      screen.queryByRole("button", { name: "編輯批購資料" }),
    ).not.toBeInTheDocument();
  });
});
