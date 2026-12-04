import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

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
const { renderStore } = await import("../store-test-support");

const PHOTO_PATH = "punch-photos/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";

const openShiftDialog = async (
  user: ReturnType<typeof renderStore>["user"],
) => {
  const heading = await screen.findByRole("heading", { name: "彩券機旁" });
  const card = heading.closest<HTMLElement>(".MuiCard-root");
  if (card === null) {
    throw new Error("找不到收銀點標題列");
  }
  await user.click(within(card).getByRole("button", { name: "開班" }));
  return screen.findByRole("dialog", { name: "開班 · 彩券機旁" });
};

/**
 * 開班視窗的 [打卡](客戶回饋 2026-12 W3):這家店的排班規則「打卡需上傳照片」開著 → 先選照片、
 * 壓縮上傳(`PUNCH_PHOTO`)再帶路徑打卡;規則關著直接打卡。
 */
describe("店面管理:開班視窗 [打卡] 的照片", () => {
  beforeEach(() => {
    globalThis.localStorage.clear();
    // 預覽對話框的本機網址:jsdom 的 File 不是 node 的 Blob,換成固定網址
    jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:punch-preview");
    jest.spyOn(URL, "revokeObjectURL").mockReturnValue();
    upload.mockReset();
  });

  it("規則開著:選照片 → 上傳 → 預覽確認 → 帶照片路徑打卡", async () => {
    upload.mockResolvedValue({
      path: PHOTO_PATH,
      name: "punch.jpg",
      size: 64_000,
      contentType: "image/jpeg",
    });
    const { user, fake } = renderStore({ world: { punchPhotoRequired: true } });
    const dialog = await openShiftDialog(user);
    await user.click(
      await within(dialog).findByRole("button", { name: "打卡" }),
    );
    expect(fake.inputs.punch).toEqual([]);
    const input = document.querySelector<HTMLInputElement>(
      "[data-punch-photo-input]",
    );
    if (input === null) {
      throw new Error("找不到選照片的欄位");
    }
    await user.upload(
      input,
      new File([Uint8Array.of(255, 216, 255)], "punch.jpg", {
        type: "image/jpeg",
      }),
    );
    // 上傳完先預覽(SC-66,同我的班表):按預覽對話框的 [打卡] 才送出
    const preview = await screen.findByRole("dialog", {
      name: "確認打卡照片",
    });
    expect(fake.inputs.punch).toEqual([]);
    await user.click(within(preview).getByRole("button", { name: "打卡" }));
    await waitFor(() => {
      expect(fake.inputs.punch).toEqual([
        { entryId: "entry-morning", photoPath: PHOTO_PATH },
      ]);
    });
    expect(upload).toHaveBeenCalledWith(expect.any(File), "PUNCH_PHOTO", {
      compress: { maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024 },
    });
  });

  it("規則關著:直接打卡,不選照片", async () => {
    const { user, fake } = renderStore();
    const dialog = await openShiftDialog(user);
    await user.click(
      await within(dialog).findByRole("button", { name: "打卡" }),
    );
    await waitFor(() => {
      expect(fake.inputs.punch).toEqual([{ entryId: "entry-morning" }]);
    });
    expect(upload).not.toHaveBeenCalled();
  });
});
