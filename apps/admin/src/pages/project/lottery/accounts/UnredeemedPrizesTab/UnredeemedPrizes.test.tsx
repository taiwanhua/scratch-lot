import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { ACCOUNTS_PERMISSIONS as P } from "@repo/domain/project/lottery-accounts";

import type {
  FileUploadOptions,
  UploadedFile,
} from "@/hooks/base/useFileUpload";

// jsdom 沒有 canvas:壓縮與上傳換成替身(受測頁面必須在替身掛上之後才載入)
const upload =
  jest.fn<
    (
      file: File,
      purpose: string,
      options?: FileUploadOptions,
    ) => Promise<UploadedFile>
  >();
jest.unstable_mockModule("@/hooks/base/useFileUpload", () => ({
  useFileUpload: () => ({ upload, isUploading: false }),
}));
const { renderAccounts } = await import("../accounts-test-support");

const PHOTO_PATH =
  "unredeemed-prize-photos/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";

const photoFile = () =>
  new File([Uint8Array.of(255, 216, 255)], "ticket.jpg", {
    type: "image/jpeg",
  });

/**
 * 銀未兌(客戶回饋 2026-12 B5–B9;Figma AC-10、AC-11a / b):分頁看 `view-unredeemed-prizes`;
 * [+ 登記銀未兌] 看 `record-unredeemed-prize`;[已領獎]、[沖正] 讀 api 的 `abilities`。
 */
describe("帳戶管理:銀未兌", () => {
  beforeEach(() => {
    // 選好照片的預覽:jsdom 的 File 不是 node 的 Blob,換成固定網址
    jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:preview");
    jest.spyOn(URL, "revokeObjectURL").mockReturnValue();
    upload.mockReset();
    upload.mockResolvedValue({
      path: PHOTO_PATH,
      name: "ticket.jpg",
      size: 64_000,
      contentType: "image/jpeg",
    });
  });

  it("分頁列出日期、刮刮樂、中獎金額、稅額、給客戶、扣款帳戶、狀態;上方是未領獎的筆數與合計", async () => {
    renderAccounts({ path: "/accounts?tab=unredeemed-prizes" });
    const list = await screen.findByRole("table", { name: "銀未兌清單" });
    const cell = await within(list).findByText("5164-0565270-012");
    const row = cell.closest("tr");
    expect(row).toHaveTextContent("中山店");
    expect(row).toHaveTextContent("10,000");
    expect(row).toHaveTextContent("2,040");
    expect(row).toHaveTextContent("7,960");
    expect(row).toHaveTextContent("台灣銀行 末 34521");
    expect(row).toHaveTextContent("未領獎");
    // 別家店賣出的張前面標「外店」(AC-10)
    expect(
      within(list).getByText("外店 5164-0565270-013").closest("tr"),
    ).toHaveTextContent("已領獎");
    expect(
      screen.getByText("未領獎 1 筆,給客戶合計 7,960"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "+ 登記銀未兌" }),
    ).toBeInTheDocument();
  });

  it("沒有 view-unredeemed-prizes → 沒有分頁;只能看 → 沒有 [+ 登記銀未兌]、詳情沒有 [已領獎] [沖正]", async () => {
    renderAccounts({ permissions: [P.viewBankAccounts] });
    expect(await screen.findByText("好運彩券行新竹")).toBeInTheDocument();
    expect(
      screen.queryByRole("tab", { name: "銀未兌" }),
    ).not.toBeInTheDocument();

    const { user } = renderAccounts({
      path: "/accounts?tab=unredeemed-prizes",
      permissions: [P.viewUnredeemedPrizes],
    });
    await user.click(await screen.findByText("5164-0565270-012"));
    const dialog = await screen.findByRole("dialog", { name: "銀未兌詳情" });
    expect(
      await within(dialog).findByRole("img", { name: "中獎刮刮樂照片" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "已領獎" }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "沖正" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "+ 登記銀未兌" }),
    ).not.toBeInTheDocument();
  });

  it("[+ 登記銀未兌]:照片必填(壓縮後上傳 UNREDEEMED_PRIZE_PHOTO)、稅額依中獎金額自動算(可改)、編號已兌過 → 寫在編號下", async () => {
    const { user, prizes } = renderAccounts({
      path: "/accounts?tab=unredeemed-prizes",
    });
    await user.click(
      await screen.findByRole("button", { name: "+ 登記銀未兌" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "登記銀未兌" });
    await user.click(within(dialog).getByRole("button", { name: "登記" }));
    expect(
      await within(dialog).findByText("必填,請選照片"),
    ).toBeInTheDocument();
    expect(prizes.inputs.record).toEqual([]);

    const prize = within(dialog).getByRole("textbox", { name: /中獎金額/ });
    await user.type(prize, "12345");
    expect(within(dialog).getByRole("textbox", { name: /所得稅/ })).toHaveValue(
      "2469",
    );
    expect(within(dialog).getByRole("textbox", { name: /印花稅/ })).toHaveValue(
      "49",
    );
    expect(
      within(dialog).getByRole("textbox", { name: /給客戶金額/ }),
    ).toHaveValue("9827");

    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) {
      throw new Error("找不到選照片的欄位");
    }
    expect(
      within(dialog).getByRole("button", { name: "拍照" }),
    ).toBeInTheDocument();
    await user.upload(input, photoFile());
    // 選好 → 縮圖 + [重拍] / [換一張](AC-11a)
    expect(
      await within(dialog).findByRole("img", { name: "中獎刮刮樂照片" }),
    ).toHaveAttribute("src", "blob:preview");
    expect(
      within(dialog).getByRole("button", { name: "重拍" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "換一張" }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(upload).toHaveBeenCalledWith(
        expect.any(File),
        "UNREDEEMED_PRIZE_PHOTO",
        {
          compress: { maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024 },
        },
      );
    });

    const code = within(dialog).getByRole("textbox", { name: /刮刮樂編號/ });
    await user.type(code, "5164-0565270-099");
    await user.click(within(dialog).getByRole("button", { name: "登記" }));
    expect(
      await within(dialog).findByText("這張已經兌過獎或登記過銀未兌"),
    ).toBeInTheDocument();

    await user.clear(code);
    await user.type(code, "5164-0565270-020");
    await user.click(within(dialog).getByRole("button", { name: "登記" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "登記銀未兌" }),
      ).not.toBeInTheDocument();
    });
    expect(prizes.inputs.record.at(-1)).toMatchObject({
      orgId: "org-store-a",
      photoPath: PHOTO_PATH,
      prizeAmount: 12_345,
      incomeTax: 2469,
      stampTax: 49,
      payoutAmount: 9827,
      ticketCode: "5164-0565270-020",
      debitAccountId: null,
      debitAmount: null,
      note: null,
    });
    expect(await screen.findByText("5164-0565270-020")).toBeInTheDocument();
  });

  it("扣款金額:選了扣款帳戶才出現,預設跟著給客戶金額;超過擋下,改小照送", async () => {
    const { user, prizes } = renderAccounts({
      path: "/accounts?tab=unredeemed-prizes",
    });
    await user.click(
      await screen.findByRole("button", { name: "+ 登記銀未兌" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "登記銀未兌" });
    expect(
      within(dialog).queryByRole("textbox", { name: /扣款金額/ }),
    ).not.toBeInTheDocument();
    await user.type(
      within(dialog).getByRole("textbox", { name: /中獎金額/ }),
      "10000",
    );
    await user.click(
      within(dialog).getByRole("combobox", { name: /從銀行帳戶扣款/ }),
    );
    await user.click(
      await screen.findByRole("option", { name: "台灣銀行 末 34521" }),
    );
    const debit = within(dialog).getByRole("textbox", { name: /扣款金額/ });
    expect(debit).toHaveValue("7960");
    // 給客戶金額改了、扣款金額沒手動改過 → 跟著變
    const payout = within(dialog).getByRole("textbox", { name: /給客戶金額/ });
    await user.clear(payout);
    await user.type(payout, "7900");
    expect(debit).toHaveValue("7900");

    const input = dialog.querySelector<HTMLInputElement>('input[type="file"]');
    if (input === null) {
      throw new Error("找不到選照片的欄位");
    }
    await user.upload(input, photoFile());
    await within(dialog).findByRole("img", { name: "中獎刮刮樂照片" });

    await user.clear(debit);
    await user.type(debit, "8000");
    // 手動改過就不跟著給客戶金額
    await user.clear(payout);
    await user.type(payout, "7950");
    expect(debit).toHaveValue("8000");
    await user.click(within(dialog).getByRole("button", { name: "登記" }));
    expect(
      await within(dialog).findByText("要填大於 0、不超過給客戶金額的整數"),
    ).toBeInTheDocument();
    expect(prizes.inputs.record).toEqual([]);

    await user.clear(debit);
    await user.type(debit, "5000");
    await user.click(within(dialog).getByRole("button", { name: "登記" }));
    await waitFor(() => {
      expect(prizes.inputs.record).toHaveLength(1);
    });
    expect(prizes.inputs.record[0]).toMatchObject({
      payoutAmount: 7950,
      debitAccountId: "acc-1",
      debitAmount: 5000,
    });
  });

  it("詳情 [已領獎]:入帳金額預設 = 中獎金額 − 稅額 → 狀態改已領獎;[沖正] 寫原因", async () => {
    const { user, prizes } = renderAccounts({
      path: "/accounts?tab=unredeemed-prizes&prize=up-1",
    });
    const dialog = await screen.findByRole("dialog", { name: "銀未兌詳情" });
    await user.click(
      await within(dialog).findByRole("button", { name: "已領獎" }),
    );
    const claim = await screen.findByRole("dialog", {
      name: "已領獎 · 5164-0565270-012",
    });
    expect(
      within(claim).getByRole("textbox", { name: /入帳金額/ }),
    ).toHaveValue("7960");
    await user.click(within(claim).getByRole("combobox", { name: /入帳帳戶/ }));
    await user.click(
      await screen.findByRole("option", { name: "台灣銀行 末 34521" }),
    );
    await user.click(within(claim).getByRole("button", { name: "已領獎" }));
    await waitFor(() => {
      expect(prizes.inputs.claim).toHaveLength(1);
    });
    expect(prizes.inputs.claim[0]).toMatchObject({
      id: "up-1",
      amount: 7960,
      accountId: "acc-1",
    });
    expect(
      await within(dialog).findByText(/7,960\(台灣銀行 末 34521\)/),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "沖正" }),
    ).not.toBeInTheDocument();
  });

  it("詳情 [沖正]:原因必填;送出後狀態改已沖正", async () => {
    const { user, prizes } = renderAccounts({
      path: "/accounts?tab=unredeemed-prizes&prize=up-1",
    });
    const dialog = await screen.findByRole("dialog", { name: "銀未兌詳情" });
    await user.click(
      await within(dialog).findByRole("button", { name: "沖正" }),
    );
    const reverse = await screen.findByRole("dialog", { name: "沖正銀未兌" });
    await user.click(within(reverse).getByRole("button", { name: "沖正" }));
    expect(prizes.inputs.reverse).toEqual([]);
    await user.type(
      within(reverse).getByRole("textbox", { name: /沖正原因/ }),
      "登記錯店",
    );
    await user.click(within(reverse).getByRole("button", { name: "沖正" }));
    await waitFor(() => {
      expect(prizes.inputs.reverse).toEqual([
        { id: "up-1", reason: "登記錯店" },
      ]);
    });
    expect(await within(dialog).findByText("已沖正")).toBeInTheDocument();
  });

  it("店面兌獎帶入(B6):網址 register 打開登記視窗並帶入編號與金額", async () => {
    const register = encodeURIComponent(
      JSON.stringify({
        org: "org-store-a",
        code: "5164-0565270-030",
        prize: "20000",
      }),
    );
    renderAccounts({
      path: `/accounts?tab=unredeemed-prizes&register=${register}`,
    });
    const dialog = await screen.findByRole("dialog", { name: "登記銀未兌" });
    expect(
      within(dialog).getByRole("textbox", { name: /刮刮樂編號/ }),
    ).toHaveValue("5164-0565270-030");
    expect(
      within(dialog).getByRole("textbox", { name: /中獎金額/ }),
    ).toHaveValue("20000");
    expect(within(dialog).getByRole("textbox", { name: /所得稅/ })).toHaveValue(
      "4000",
    );
  });
});
