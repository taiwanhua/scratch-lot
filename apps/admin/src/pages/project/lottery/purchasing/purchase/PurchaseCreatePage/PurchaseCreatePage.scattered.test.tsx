import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { renderPurchasePage } from "../purchase-test-support";

const CREATE = "/purchasing/purchase/create-page/purchase";

const pickScattered = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole("combobox", { name: "進貨方式" }));
  await user.click(
    await screen.findByRole("option", { name: "零散(不是整本)" }),
  );
};

/**
 * 進貨單新增頁的零散進貨(2026-12 客戶回饋 P8–P10;Figma PU-05-2、PU-05-3):進貨方式選零散 → 刷這段的兩端;
 * 等另一端時不能存 / 送出;加列後先查,整本已在系統的列標紅字、不能送出。
 */
describe("進貨單新增頁:零散進貨", () => {
  it("刷一端 → 等另一端(不能存草稿 / 送出);刷另一端 → 一列「零散」#061–100、組標題分開算本與張", async () => {
    const user = userEvent.setup();
    const { formsFake } = renderPurchasePage({
      path: `${CREATE}?branch=org-store-a`,
    });
    await pickScattered(user);
    const scan = screen.getByRole("textbox", { name: "刷條碼加入" });
    await user.type(scan, "5164-1-056527-100-0-6{Enter}");
    expect(
      await screen.findByText(
        "等另一端:056527 已刷 #100,刷這段的另一端,或按 [只要這一張]",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("已刷 #100 · 等另一端")).toBeInTheDocument();
    expect(
      screen.getByText("還有 1 列在等另一端:刷這段的另一端,或按 [只要這一張]"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "送出" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "存草稿" })).toBeDisabled();

    await user.type(scan, "5164-1-056527-061-0-6{Enter}");
    const table = await screen.findByRole("table", {
      name: /5164 發大財/,
    });
    expect(table).toHaveAccessibleName(
      "5164 發大財 · 200 元(0 本 + 零散 40 張)小計 7,360",
    );
    expect(within(table).getByText("#061–100")).toBeInTheDocument();
    expect(within(table).getByText("零散")).toBeInTheDocument();
    expect(within(table).getByText("8,000")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "送出" })).toBeEnabled();
    });
    await user.click(screen.getByRole("button", { name: "送出" }));
    await waitFor(() => {
      expect(formsFake.inputs.createAndSubmitFormSubmission).toHaveLength(1);
    });
    const [sent] = formsFake.inputs.createAndSubmitFormSubmission;
    expect(sent.values).toMatchObject({
      lines: [
        expect.objectContaining({
          mode: "scattered",
          book_no: "0056527",
          ticket_nos: "061-100",
          tickets: 40,
          book_price: 8000,
        }),
      ],
    });
  });

  it("[只要這一張] → 只進刷到的那一張;整本已在系統的本 → 列上紅字、不能送出", async () => {
    const user = userEvent.setup();
    renderPurchasePage({ path: `${CREATE}?branch=org-store-a` });
    await pickScattered(user);
    const scan = screen.getByRole("textbox", { name: "刷條碼加入" });
    await user.type(scan, "5164-1-056527-071-0-6{Enter}");
    await user.click(await screen.findByRole("button", { name: "只要這一張" }));
    expect(await screen.findByText("#071")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "送出" })).toBeEnabled();
    });

    await user.type(scan, "5164-1-056600-001-0-6{Enter}");
    await user.click(await screen.findByRole("button", { name: "只要這一張" }));
    expect(
      await screen.findByText("056600 整本已在系統(中山店),不能再進"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("有 1 列零散不能進,請移除或改刷後再送出"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "送出" })).toBeDisabled();
  });
});
