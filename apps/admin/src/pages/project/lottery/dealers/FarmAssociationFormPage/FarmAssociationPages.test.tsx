import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { LotteryDealerType, LotteryFarmAssociationStatus } from "@repo/graphql";

import { expectButtonOrder } from "@/test/button-order";
import {
  FARM_ASSOCIATION_TEST_ROUTES,
  farmAssociationFixtures,
} from "@/test/msw/project/farm-associations-fixtures";
import { restoreViewportAfterEach, setupFakeViewport } from "@/test/viewport";

import { DEALERS_TEST_ROUTES, renderDealers } from "../dealers-test-support";

setupFakeViewport();
restoreViewportAfterEach();

const LIST = `${DEALERS_TEST_ROUTES.list}?tab=farm-associations`;
const VIEW_SANCHONG = `${FARM_ASSOCIATION_TEST_ROUTES.viewPage}/farm-1`;
const CREATE = FARM_ASSOCIATION_TEST_ROUTES.createPage;
const EDIT_SANCHONG = `${FARM_ASSOCIATION_TEST_ROUTES.editPage}/farm-1`;
const EDIT_LUZHOU = `${FARM_ASSOCIATION_TEST_ROUTES.editPage}/farm-2`;

/** 農會分頁(客戶回饋 2026-12;Figma DE-12)。 */
describe("農會分頁", () => {
  it("分頁在批售客戶之後;欄位、綁定數與狀態", async () => {
    renderDealers({ path: LIST });
    const row = await screen.findByRole("row", { name: /三重區農會/ });
    expect(
      within(screen.getByRole("tablist", { name: "經銷商管理分頁" }))
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["甲類", "乙類", "關係人", "批售客戶", "農會"]);
    expect(within(row).getByText("1 位")).toBeInTheDocument();
    expect(within(row).getByText("啟用")).toBeInTheDocument();
    const stopped = screen.getByRole("row", { name: /五股區農會/ });
    expect(within(stopped).getByText("停用")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+ 新增農會" }),
    ).toBeInTheDocument();
  });

  it("關鍵字送給 api", async () => {
    const { user, farm } = renderDealers({ path: LIST });
    await screen.findByRole("row", { name: /三重區農會/ });
    await user.type(
      screen.getByRole("textbox", { name: "關鍵字(名稱、地址、電話)" }),
      "蘆洲",
    );
    await waitFor(() => {
      expect(farm.listInputs.at(-1)).toMatchObject({ keyword: "蘆洲" });
    });
  });

  it("沒綁 dealers.farm-associations:沒有這個分頁", async () => {
    renderDealers({ withFarmAssociations: false });
    await screen.findByRole("row", { name: /陳志明/ });
    expect(screen.queryByRole("tab", { name: "農會" })).not.toBeInTheDocument();
  });

  it("店長(只綁分頁與詳情頁):看得到清單,沒有新增按鈕(J5)", async () => {
    renderDealers({ path: LIST, farmPermissions: [] });
    await screen.findByRole("row", { name: /三重區農會/ });
    expect(
      screen.queryByRole("button", { name: /\+ 新增/ }),
    ).not.toBeInTheDocument();
  });
});

/** 農會詳情頁(Figma DE-13a / DE-13b)。 */
describe("農會詳情頁", () => {
  it("標頭摘要與基本資料;按鈕順序 [← 返回列表] [編輯]", async () => {
    renderDealers({ path: VIEW_SANCHONG });
    expect(
      await screen.findByRole("heading", { name: "三重區農會" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("電話 0229812345 · 綁定 1 位甲類"),
    ).toBeInTheDocument();
    expect(screen.getByText("新北市三重區正義北路 1 號")).toBeInTheDocument();
    expect(screen.getByText("每季初統一送件")).toBeInTheDocument();
    expectButtonOrder(["← 返回列表", "編輯"]);
  });

  it("綁定的甲類分頁:用農會篩甲類清單", async () => {
    const { user, fake } = renderDealers({ path: VIEW_SANCHONG });
    await screen.findByRole("heading", { name: "三重區農會" });
    await user.click(screen.getByRole("tab", { name: "綁定的甲類" }));
    expect(
      await screen.findByRole("row", { name: /陳志明/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("row", { name: /林大同/ }),
    ).not.toBeInTheDocument();
    expect(fake.listInputs.at(-1)).toMatchObject({
      type: LotteryDealerType.A,
      farmAssociationId: "farm-1",
    });
  });

  it("canEdit = false(店長或共用進來的):看不到 [編輯]", async () => {
    renderDealers({
      path: VIEW_SANCHONG,
      farmPermissions: [],
      farmAssociations: farmAssociationFixtures.map((association) => ({
        ...association,
        abilities: { ...association.abilities, canEdit: false },
      })),
    });
    await screen.findByRole("heading", { name: "三重區農會" });
    expect(
      screen.queryByRole("button", { name: "編輯" }),
    ).not.toBeInTheDocument();
  });
});

/** 農會新增 / 編輯頁(Figma DE-14)。 */
describe("農會新增 / 編輯頁", () => {
  it("名稱同名:欄位下方提醒、照樣能存(J6);文字欄全空送 null", async () => {
    const { user, farm } = renderDealers({ path: CREATE });
    const name = await screen.findByRole("textbox", { name: "農會名稱" });
    await user.type(name, "三重區農會");
    await waitFor(() => {
      expect(name).toHaveAccessibleDescription(
        "已有同名的農會:三重區農會(0229812345)",
      );
    });
    expect(name).not.toBeInvalid();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(farm.inputs.create).toEqual([
        {
          name: "三重區農會",
          address: null,
          phone: null,
          status: LotteryFarmAssociationStatus.Active,
          note: null,
          shareOrgs: [],
        },
      ]);
    });
    expect(
      await screen.findByRole("heading", { name: "三重區農會" }),
    ).toBeInTheDocument();
  });

  it("編輯:自己不算同名、只送動過的欄位;動作列 [刪除] … [取消] [儲存]", async () => {
    const { user, farm } = renderDealers({ path: EDIT_SANCHONG });
    const name = await screen.findByRole("textbox", { name: "農會名稱" });
    expectButtonOrder(["刪除", "取消", "儲存"]);
    await user.click(screen.getByRole("combobox", { name: /狀態/ }));
    await user.click(await screen.findByRole("option", { name: "停用" }));
    expect(name).not.toHaveAccessibleDescription();
    await user.click(screen.getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(farm.inputs.update).toEqual([
        { id: "farm-1", status: LotteryFarmAssociationStatus.Inactive },
      ]);
    });
  });

  it("刪除被甲類綁定的農會:擋下並提示改成停用,留在編輯頁", async () => {
    const { user, farm } = renderDealers({ path: EDIT_SANCHONG });
    await user.click(await screen.findByRole("button", { name: "刪除" }));
    const dialog = await screen.findByRole("dialog", { name: "刪除農會" });
    await user.click(within(dialog).getByRole("button", { name: "刪除" }));
    expect(
      await screen.findByText(
        "三重區農會已有甲類綁定,不能刪除;不再往來請把狀態改成停用",
      ),
    ).toBeInTheDocument();
    expect(farm.inputs.delete).toEqual([{ id: "farm-1" }]);
    expect(
      screen.getByRole("textbox", { name: "農會名稱" }),
    ).toBeInTheDocument();
  });

  it("刪除沒被綁定的農會:刪掉後回列表", async () => {
    const { user } = renderDealers({ path: EDIT_LUZHOU });
    await user.click(await screen.findByRole("button", { name: "刪除" }));
    const dialog = await screen.findByRole("dialog", { name: "刪除農會" });
    await user.click(within(dialog).getByRole("button", { name: "刪除" }));
    expect(await screen.findByText("已刪除農會")).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "經銷商管理" }),
    ).toBeInTheDocument();
  });
});
