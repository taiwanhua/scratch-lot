import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { sampleBookDetail } from "@/test/msw/project/lottery/inventory-fixtures";

import { renderInventory } from "../inventory-test-support";

const BOOK = "/inventory/book-page/b-056527";
const TITLE = "5164 發大財 · 本號 056527";

const grid = () => screen.getAllByRole("group", { name: "張數格子" })[0];

/** 零散本:本 056527 的 #001–005 還沒進貨(未進貨)。 */
const scatteredDetail = () => {
  const base = sampleBookDetail();
  const notPurchased = new Set(["001", "002", "003", "004", "005"]);
  return {
    ...base,
    tickets: base.tickets.map((ticket) =>
      notPurchased.has(ticket.ticketNo)
        ? { ...ticket, status: "not_purchased" }
        : ticket,
    ),
  };
};

/**
 * 本的詳情:零散本的 [改成跳號](2026-12 客戶回饋 M-4):未進貨的格子能選(只為了這個動作),
 * 選到的全是未進貨 → [改成跳號];原因必填,寫明迄號往後加幾張。
 */
describe("本的詳情:改成跳號", () => {
  it("選未進貨的張 → [改成跳號] → 原因必填 → 送出選到的張", async () => {
    const { user, fake } = renderInventory({
      path: BOOK,
      world: { details: [scatteredDetail()] },
    });
    await screen.findByRole("heading", { name: TITLE });
    await user.click(within(grid()).getByRole("button", { name: /^#001 / }));
    await user.click(within(grid()).getByRole("button", { name: /^#002 / }));
    // 未進貨和未售混選 → 沒有共同的按鈕
    await user.click(within(grid()).getByRole("button", { name: /^#090 / }));
    expect(screen.queryByRole("button", { name: "改成跳號" })).toBeNull();
    await user.click(within(grid()).getByRole("button", { name: /^#090 / }));
    await user.click(screen.getByRole("button", { name: "改成跳號" }));
    const dialog = await screen.findByRole("dialog", { name: /改成跳號/ });
    expect(
      within(dialog).getByText("已選 2 張未進貨:#001–002"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(/最後張號往後加 2 張\(#103–104,未進貨\)/),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("button", { name: "確認改成跳號" }),
    );
    expect(fake.inputs.skipNotPurchased).toEqual([]);
    await user.click(within(dialog).getByRole("combobox", { name: /原因/ }));
    await user.click(await screen.findByRole("option", { name: "標註錯誤" }));
    await user.click(
      within(dialog).getByRole("button", { name: "確認改成跳號" }),
    );
    await waitFor(() => {
      expect(fake.inputs.skipNotPurchased).toEqual([
        expect.objectContaining({
          bookId: scatteredDetail().book.id,
          tickets: [
            expect.objectContaining({ ticketId: "t-001" }),
            expect.objectContaining({ ticketId: "t-002" }),
          ],
          reasonKey: expect.any(String),
        }),
      ]);
    });
  });
});
