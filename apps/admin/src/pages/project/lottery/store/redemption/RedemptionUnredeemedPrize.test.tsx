import { beforeEach, describe, expect, it } from "@jest/globals";
import { screen, within } from "@testing-library/react";

import { ACCOUNTS_PERMISSIONS } from "@repo/domain/project/lottery-accounts";

import { writeLocalCashPoint } from "@/lib/project/lottery/local-cash-point";

import { renderStore } from "../store-test-support";

const STORE_A = "org-store-a";

/** 打開「店內櫃台」的兌獎視窗,刷編號、填金額。 */
const openRedeem = async (
  user: ReturnType<typeof renderStore>["user"],
  code: string,
  amount: string,
) => {
  const heading = await screen.findByRole("heading", { name: "店內櫃台" });
  const counter = heading.closest<HTMLElement>(".MuiCard-root");
  if (counter === null) {
    throw new Error("找不到收銀點標題列:店內櫃台");
  }
  await user.click(within(counter).getByRole("button", { name: "兌獎" }));
  const dialog = await screen.findByRole("dialog", {
    name: "兌獎 · 店內櫃台",
  });
  await user.type(
    within(dialog).getByRole("textbox", { name: "刷背面編號" }),
    code,
  );
  await user.type(
    within(dialog).getByRole("textbox", { name: "中獎金額" }),
    amount,
  );
  return dialog;
};

/**
 * 兌獎超過 5,000 的 [登記銀未兌](客戶回饋 2026-12 B6):有帳戶管理的登記銀未兌權限才有;
 * 按下帶到帳戶管理的銀未兌分頁,登記視窗帶入編號與金額。
 */
describe("店面管理:兌獎超過 5,000 → [登記銀未兌]", () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    writeLocalCashPoint(STORE_A, "cp-counter");
  });

  it("沒有登記銀未兌權限 → 只提示請客人到銀行兌獎,沒有 [登記銀未兌]", async () => {
    const { user } = renderStore();
    const dialog = await openRedeem(user, "5164-0565270-040", "20000");
    expect(
      within(dialog).getByText("單張超過 5,000 元:請客人到銀行兌獎"),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "登記銀未兌" }),
    ).not.toBeInTheDocument();
  });

  it("有權限 → [登記銀未兌] 帶到銀未兌分頁,登記視窗帶入編號與金額", async () => {
    const { user } = renderStore({
      accountsPermissions: [
        ACCOUNTS_PERMISSIONS.viewUnredeemedPrizes,
        ACCOUNTS_PERMISSIONS.recordUnredeemedPrize,
      ],
    });
    const dialog = await openRedeem(user, "5164-0565270-040", "20000");
    await user.click(
      within(dialog).getByRole("button", { name: "登記銀未兌" }),
    );
    const register = await screen.findByRole("dialog", {
      name: "登記銀未兌",
    });
    expect(
      within(register).getByRole("textbox", { name: /刮刮樂編號/ }),
    ).toHaveValue("5164-0565270-040");
    expect(
      within(register).getByRole("textbox", { name: /中獎金額/ }),
    ).toHaveValue("20000");
  });
});
