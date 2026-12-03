import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { game } from "@/test/msw/project/lottery/master-data-fixtures";
import { restoreViewportAfterEach, setMobileViewport } from "@/test/viewport";

import { renderMasterData } from "../master-data-test-support";

restoreViewportAfterEach();

/**
 * 遊戲列表的篩選(RW-01 / RW-01b,`components/base/FilterDrawer`):
 * 電腦是篩選列、改了立刻套用;窄螢幕是 [篩選 (N)] + 抽屜,按 [套用] 才套用(手機列表是卡片,代號與名稱在同一行)。
 */
describe("遊戲列表的篩選", () => {
  it("電腦:篩選列直接改狀態 → 立刻套用", async () => {
    const { user } = renderMasterData();
    expect(await screen.findByText("金好運")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^篩選/ }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "狀態" }));
    await user.click(await screen.findByRole("option", { name: "停售" }));
    expect(await screen.findByText("舊彩")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText("金好運")).not.toBeInTheDocument();
    });
  });

  it("手機:[篩選 (1)] 打開抽屜;改的是草稿,關掉不套用;[套用] 才套用", async () => {
    setMobileViewport();
    const { user } = renderMasterData();
    expect(await screen.findByText(/金好運/)).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "狀態" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "篩選 (1)" }));
    const drawer = await screen.findByRole("presentation");
    await user.click(within(drawer).getByRole("combobox", { name: "狀態" }));
    await user.click(await screen.findByRole("option", { name: "停售" }));
    await user.click(within(drawer).getByRole("button", { name: "套用" }));

    expect(await screen.findByText(/舊彩/)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText(/金好運/)).not.toBeInTheDocument();
    });
  });

  it("手機:[清除] 把草稿改回全部,[套用] 後兩種狀態都列,按鈕沒有括號", async () => {
    setMobileViewport();
    const { user } = renderMasterData();
    await user.click(await screen.findByRole("button", { name: "篩選 (1)" }));
    const drawer = await screen.findByRole("presentation");
    await user.click(within(drawer).getByRole("button", { name: "清除" }));
    await user.click(within(drawer).getByRole("button", { name: "套用" }));
    expect(await screen.findByText(/舊彩/)).toBeInTheDocument();
    expect(screen.getByText(/金好運/)).toBeInTheDocument();
    // 抽屜關閉動畫結束、背景不再 aria-hidden 後才找得到按鈕
    expect(
      await screen.findByRole("button", { name: "篩選" }),
    ).toBeInTheDocument();
  });
});

/**
 * 停售日(2026-12 客戶回饋 L1、L4;Figma MD-01-2):api 算好的狀態 → 即將停售帶剩幾天(警告)、已過停售日(錯誤);
 * 篩選 30 天內停售 / 已過停售日;手機卡片也有停售日與兌獎截止日。
 */
describe("遊戲列表的停售日", () => {
  const world = {
    games: [
      game({
        id: "g-soon",
        gameCode: "5301",
        name: "快停售",
        discontinuedState: "expiring",
        daysToDiscontinued: 16,
      }),
      game({
        id: "g-past",
        gameCode: "5302",
        name: "過停售",
        discontinuedState: "expired",
        daysToDiscontinued: -3,
      }),
      game({ id: "g-ok", gameCode: "5303", name: "還很久" }),
    ],
  };

  it("電腦:停售日欄掛標籤、兌獎截止日欄;篩選 30 天內停售只留那一款", async () => {
    const { user } = renderMasterData({ world });
    const table = await screen.findByRole("table", { name: "遊戲列表" });
    expect(await within(table).findByText("快停售")).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "停售日" }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "兌獎截止日" }),
    ).toBeInTheDocument();
    const soon = within(table).getByRole("row", { name: /快停售/ });
    expect(within(soon).getByText("即將停售 · 剩 16 天")).toBeInTheDocument();
    const past = within(table).getByRole("row", { name: /過停售/ });
    expect(within(past).getByText("已過停售日")).toBeInTheDocument();
    const ok = within(table).getByRole("row", { name: /還很久/ });
    expect(within(ok).queryByText(/停售/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "停售日" }));
    await user.click(
      await screen.findByRole("option", { name: "30 天內停售" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("過停售")).not.toBeInTheDocument();
    });
    expect(screen.getByText("快停售")).toBeInTheDocument();
    expect(screen.queryByText("還很久")).not.toBeInTheDocument();
  });

  it("手機卡片:停售日(標籤在日期前)與兌獎截止日", async () => {
    setMobileViewport();
    renderMasterData({ world });
    expect(await screen.findByText("即將停售 · 剩 16 天")).toBeInTheDocument();
    expect(screen.getAllByText(/^兌獎截止日 /)).toHaveLength(3);
  });
});
