import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { lotterySettingsOrgs } from "@/test/msw/project/lottery/lottery-settings-fixtures";

import { renderLotterySettings } from "../lottery-settings-test-support";

const { tenant, zhongshan } = lotterySettingsOrgs;

const rowOf = async (key: string): Promise<HTMLElement> => {
  await screen.findByText("盤點制度");
  const row = document.querySelector<HTMLElement>(
    `[data-setting-key="${CSS.escape(key)}"]`,
  );
  if (row === null) {
    throw new TypeError(`找不到設定列 ${key}`);
  }
  return row;
};

/** 開班預設零用金(客戶回饋 2026-12;Figma CS-50a-3、CS-50k)。 */
describe("刮刮樂設定:開班預設零用金", () => {
  it("開班預設零用金:沒設定寫「不帶入(0 元)」;[自訂] 填金額,不是非負整數不能存(CS-50a-3、CS-50k)", async () => {
    const { user, fake } = renderLotterySettings({
      world: { ownRows: { [tenant.id]: { opening_float: "3000" } } },
    });
    const row = await rowOf("opening_float");
    expect(within(row).getAllByText("3,000 元")).not.toHaveLength(0);
    expect(within(row).getByText("沿用:好運彩券行")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "自訂" }));
    const dialog = await screen.findByRole("dialog", {
      name: "開班預設零用金 · 中山店",
    });
    const input = within(dialog).getByRole("textbox", {
      name: "開班預設零用金",
    });
    await user.clear(input);
    await user.type(input, "-5");
    expect(within(dialog).getByText("請輸入 0 以上的整數金額")).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "儲存" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "5000");
    await user.click(within(dialog).getByRole("button", { name: "儲存" }));
    await waitFor(() => {
      expect(fake.inputs.customize).toEqual([
        { orgId: zhongshan.id, key: "opening_float", option: "5000" },
      ]);
    });
    const updated = await rowOf("opening_float");
    expect(await within(updated).findByText("本店自訂")).toBeInTheDocument();
    expect(within(updated).getByText("上層:3,000 元")).toBeInTheDocument();
  });
});
