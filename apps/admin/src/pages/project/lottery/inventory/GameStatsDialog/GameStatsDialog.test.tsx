import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { INVENTORY_PERMISSIONS as P } from "@repo/domain/project/lottery";

import { ALL_INVENTORY_PERMISSIONS } from "@/test/msw/project/lottery/inventory-fixtures";

import { renderInventory } from "../inventory-test-support";

/**
 * 依遊戲統計(Figma IN-07;D4、D5):按鈕只在庫存分頁、[查刮刮樂] 右邊;對話框有合計摘要、每款遊戲一列 + 合計列,
 * 批購成本要 `inventory.show-cost`。
 */
describe("依遊戲統計", () => {
  it("庫存分頁:[依遊戲統計] 在 [查刮刮樂] 右邊;對話框標題帶分店、摘要與合計列、批購成本欄", async () => {
    const { user } = renderInventory();
    const lookup = await screen.findByRole("button", { name: "查刮刮樂" });
    const stats = screen.getByRole("button", { name: "依遊戲統計" });
    expect(
      lookup.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    await user.click(stats);
    const dialog = await screen.findByRole("dialog", {
      name: "依遊戲統計 · 中山店",
    });
    expect(
      await within(dialog).findByText(/^目前庫存總張數 \d+ 張$/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/^總庫存金額.+ 元 · 總批購成本 [\d,]+ 元$/),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("columnheader", { name: "批購成本" }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText("合計")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "關閉" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("沒有 inventory.show-cost:不顯示批購成本", async () => {
    const permissions = ALL_INVENTORY_PERMISSIONS.filter(
      (key) => key !== P.showCost,
    );
    const { user } = renderInventory({ permissions });
    await user.click(await screen.findByRole("button", { name: "依遊戲統計" }));
    const dialog = await screen.findByRole("dialog", {
      name: "依遊戲統計 · 中山店",
    });
    expect(await within(dialog).findByText("合計")).toBeInTheDocument();
    expect(within(dialog).queryByText(/總批購成本/)).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("columnheader", { name: "批購成本" }),
    ).not.toBeInTheDocument();
  });

  it("其他分頁沒有 [依遊戲統計]", async () => {
    const { user } = renderInventory();
    await user.click(await screen.findByRole("tab", { name: "待查·遺失" }));
    expect(
      await screen.findByRole("button", { name: "查刮刮樂" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "依遊戲統計" }),
      ).not.toBeInTheDocument();
    });
  });
});
