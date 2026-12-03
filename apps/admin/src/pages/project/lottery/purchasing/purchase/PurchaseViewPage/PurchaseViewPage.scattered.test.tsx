import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { scatteredPurchaseReceiving } from "@/test/msw/project/lottery/purchase-fixtures";

import { renderPurchasePage } from "../purchase-test-support";

const VIEW = "/purchasing/purchase/view-page/doc-p33";

/**
 * 進貨單檢視頁點收零散列(2026-12 客戶回饋 P13、P14;Figma PU-06-2):刷這段頭尾兩張,先刷哪端都可以。
 */
describe("進貨單檢視頁:點收零散列", () => {
  it("列標「零散」、張號 #061–100;進度分開寫整本與零散;刷中間 → 擋下;刷一端 → 等另一端;刷另一端 → 點收", async () => {
    const user = userEvent.setup();
    const { purchaseFake } = renderPurchasePage({
      path: VIEW,
      purchase: { receiving: scatteredPurchaseReceiving() },
    });
    expect(
      await screen.findByText("整本 1 / 1、零散 0 / 40 張"),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", { name: /5164 發大財/ });
    expect(within(table).getByText("#061–100")).toBeInTheDocument();
    expect(within(table).getByText("零散")).toBeInTheDocument();
    expect(
      within(table).getByRole("columnheader", { name: "最後張號 / 張號" }),
    ).toBeInTheDocument();

    const scan = screen.getByRole("textbox", { name: "刷條碼點收" });
    await user.type(scan, "5164-1-056700-070-0-6{Enter}");
    expect(
      await screen.findByText("刷到這段中間的張,請刷這段頭尾的其中一張"),
    ).toBeInTheDocument();
    await user.clear(scan);
    await user.type(scan, "5164-1-056700-100-0-6{Enter}");
    expect(
      await screen.findByText(
        "等另一端:056700 已刷 #100,請刷這段的另一端 #061",
      ),
    ).toBeInTheDocument();
    expect(scan).toHaveValue("");
    await user.type(scan, "5164-1-056700-061-0-6{Enter}");
    await waitFor(() => {
      expect(
        // 這次只點收了零散的一段 →「1 段」(有整本時「N 本 + M 段」)
        screen.getByRole("button", { name: "完成這次點收(1 段)" }),
      ).toBeEnabled();
    });
    expect(purchaseFake.scanned).toEqual([
      "5164-1-056700-070-0-6",
      "5164-1-056700-100-0-6",
      "5164-1-056700-061-0-6",
    ]);
  });
});
