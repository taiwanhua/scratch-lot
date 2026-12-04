import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { ACCOUNTS_PERMISSIONS as P } from "@repo/domain/project/lottery-accounts";

import { renderAccounts } from "../accounts-test-support";

/**
 * 客戶代墊款(專案規格 10.5;Figma AC-08 分頁、AC-09 詳情):
 * 分頁看 `view-customer-advances`;[+ 新增客戶帳戶] 看 `edit-customer-advance-account`;帳戶管理只能沖正(C2)。
 */
describe("帳戶管理:客戶代墊款", () => {
  it("分頁列出客戶、分店、餘額與欠款方向;最近一筆寫類型與金額", async () => {
    renderAccounts({ path: "/accounts?tab=customer-advances" });
    const list = await screen.findByRole("table", {
      name: "客戶代墊款帳戶清單",
    });
    const chenCell = await within(list).findByText("陳先生");
    const chen = chenCell.closest("tr");
    expect(chen).not.toBeNull();
    expect(chen).toHaveTextContent("中山店");
    expect(chen).toHaveTextContent("1,000");
    expect(chen).toHaveTextContent("客戶欠店");
    expect(chen).toHaveTextContent("代墊 1,000");
    const wang = within(list).getByText("王小姐").closest("tr");
    expect(wang).toHaveTextContent("-1,500");
    expect(wang).toHaveTextContent("店欠客戶");
    expect(wang).toHaveTextContent("支付客戶 500");
    expect(
      screen.getByRole("button", { name: "+ 新增客戶帳戶" }),
    ).toBeInTheDocument();
  });

  it("沒有 view-customer-advances → 沒有分頁;沒有 edit-customer-advance-account → 沒有 [+ 新增客戶帳戶]", async () => {
    renderAccounts({ permissions: [P.viewBankAccounts, P.viewCash] });
    expect(await screen.findByText("好運彩券行新竹")).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "客戶代墊款" }),
    ).not.toBeInTheDocument();

    renderAccounts({
      path: "/accounts?tab=customer-advances",
      permissions: [P.viewCustomerAdvances],
    });
    expect(await screen.findAllByText("陳先生")).not.toHaveLength(0);
    expect(
      screen.queryByRole("button", { name: "+ 新增客戶帳戶" }),
    ).not.toBeInTheDocument();
  });

  it("[+ 新增客戶帳戶]:同一家店重名 → 寫在客戶名稱下;改名送出 → 新帳戶出現在清單", async () => {
    const { user, customers } = renderAccounts({
      path: "/accounts?tab=customer-advances",
    });
    await user.click(
      await screen.findByRole("button", { name: "+ 新增客戶帳戶" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "新增客戶帳戶" });
    await user.click(within(dialog).getByRole("button", { name: "新增" }));
    expect(
      await within(dialog).findByText("必填,最多 50 個字"),
    ).toBeInTheDocument();

    const name = within(dialog).getByRole("textbox", { name: /客戶名稱/ });
    await user.type(name, "陳先生");
    await user.click(within(dialog).getByRole("button", { name: "新增" }));
    expect(
      await within(dialog).findByText("這家店已經有同名的客戶帳戶"),
    ).toBeInTheDocument();

    await user.clear(name);
    await user.type(name, "林太太");
    await user.click(within(dialog).getByRole("button", { name: "新增" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "新增客戶帳戶" }),
      ).not.toBeInTheDocument();
    });
    expect(customers.inputs.create.at(-1)).toEqual({
      orgId: "org-store-a",
      name: "林太太",
      phone: null,
      note: null,
    });
    expect(await screen.findByText("林太太")).toBeInTheDocument();
  });

  it("詳情:餘額與欠款方向、交易清單依時間累加;沖正寫原因 → 該筆變「已沖正」、餘額回到 0;有交易不能刪除", async () => {
    const { user, customers } = renderAccounts({
      path: "/accounts/customer-advance-page/ca-2",
    });
    const list = await screen.findByRole("table", { name: "客戶代墊款交易" });
    const payableCell = await within(list).findByText("應付客戶");
    const payable = payableCell.closest("tr");
    expect(payable).toHaveTextContent("交班結帳 · 櫃台");
    expect(payable).toHaveTextContent("2,000");
    expect(payable).toHaveTextContent("-2,000");
    const payout = within(list).getByText("支付客戶").closest("tr");
    expect(payout).toHaveTextContent("看板");
    expect(payout).toHaveTextContent("-1,500");
    expect(screen.getByText("店欠客戶")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "刪除帳戶" })).toBeDisabled();
    // 帳戶管理不登記交易(C2)
    expect(
      screen.queryByRole("button", { name: "登記交易" }),
    ).not.toBeInTheDocument();

    if (payout === null) {
      throw new Error("找不到支付客戶那一列");
    }
    await user.click(within(payout).getByRole("button", { name: "沖正" }));
    const dialog = await screen.findByRole("dialog", { name: "沖正" });
    await user.type(
      within(dialog).getByRole("textbox", { name: /原因/ }),
      "付錯人",
    );
    await user.click(within(dialog).getByRole("button", { name: "沖正" }));
    await waitFor(() => {
      expect(customers.inputs.reverse).toEqual([
        { id: "cat-3", reason: "付錯人" },
      ]);
    });
    expect(await screen.findByText("已沖正")).toBeInTheDocument();
    expect(await screen.findByText("-2,000", { selector: "h6" })).toBeVisible();
  });
});
