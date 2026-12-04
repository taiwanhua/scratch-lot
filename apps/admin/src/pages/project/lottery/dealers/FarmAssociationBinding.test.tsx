import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { restoreViewportAfterEach, setupFakeViewport } from "@/test/viewport";

import { DEALERS_TEST_ROUTES, renderDealers } from "./dealers-test-support";

setupFakeViewport();
restoreViewportAfterEach();

const EDIT_CHEN = `${DEALERS_TEST_ROUTES.editPage}/dealer-a-1`;
const EDIT_LIN = `${DEALERS_TEST_ROUTES.editPage}/dealer-a-2`;
const VIEW_CHEN = `${DEALERS_TEST_ROUTES.viewPage}/dealer-a-1`;

/** 甲類綁農會(多對一,欄位在甲類上;客戶回饋 2026-12 J4,Figma DE-01-2 / DE-03-2 / DE-04-2)。 */
describe("甲類的農會", () => {
  it("甲類清單:農會欄;農會篩選送 farmAssociationId", async () => {
    const { user, fake } = renderDealers();
    const row = await screen.findByRole("row", { name: /陳志明/ });
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).toContain("農會");
    expect(within(row).getByText("三重區農會")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "農會" }));
    await user.click(await screen.findByRole("option", { name: "三重區農會" }));
    await waitFor(() => {
      expect(fake.listInputs.at(-1)?.farmAssociationId).toBe("farm-1");
    });
    expect(
      await screen.findByRole("row", { name: /陳志明/ }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.queryByRole("row", { name: /林大同/ }),
      ).not.toBeInTheDocument();
    });
  });

  it("沒綁 dealers.farm-associations:甲類清單沒有農會欄與篩選", async () => {
    renderDealers({ withFarmAssociations: false });
    await screen.findByRole("row", { name: /陳志明/ });
    expect(
      screen.getAllByRole("columnheader").map((header) => header.textContent),
    ).not.toContain("農會");
    expect(
      screen.queryByRole("combobox", { name: "農會" }),
    ).not.toBeInTheDocument();
  });

  it("甲類編輯:挑選器只列啟用中的農會,選了送 farmAssociationId", async () => {
    const { user, fake } = renderDealers({ path: EDIT_LIN });
    const picker = await screen.findByRole("combobox", { name: "農會" });
    expect(picker).toHaveAccessibleDescription("選填;只列出啟用中的農會");
    await user.click(picker);
    expect(
      await screen.findByRole("option", { name: "蘆洲區農會 · 0222812345" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /五股區農會/ }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole("option", { name: "蘆洲區農會 · 0222812345" }),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(fake.inputs.updateLotteryDealer).toEqual([
        { id: "dealer-a-2", farmAssociationId: "farm-2" },
      ]);
    });
  });

  it("甲類編輯:清掉農會送 null", async () => {
    const { user, fake } = renderDealers({ path: EDIT_CHEN });
    const picker = await screen.findByRole("combobox", { name: "農會" });
    expect(picker).toHaveValue("三重區農會 · 0229812345");
    // MUI 的清除鈕在欄位取得焦點時才出現
    await user.click(picker);
    await user.click(
      within(
        picker.closest(".MuiAutocomplete-root") ?? document.body,
      ).getByTitle("Clear"),
    );
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(fake.inputs.updateLotteryDealer).toEqual([
        { id: "dealer-a-1", farmAssociationId: null },
      ]);
    });
  });

  it("沒綁 dealers.farm-associations:甲類表單沒有農會欄", async () => {
    renderDealers({ path: EDIT_CHEN, withFarmAssociations: false });
    await screen.findByRole("textbox", { name: /姓名/ });
    expect(
      screen.queryByRole("combobox", { name: "農會" }),
    ).not.toBeInTheDocument();
  });

  it("甲類詳情:標頭與經銷商資料顯示農會", async () => {
    renderDealers({ path: VIEW_CHEN });
    await screen.findByRole("heading", { name: /陳志明/ });
    expect(screen.getAllByText(/農會:三重區農會/).length).toBeGreaterThan(0);
    expect(screen.getByText("三重區農會")).toBeInTheDocument();
  });
});
