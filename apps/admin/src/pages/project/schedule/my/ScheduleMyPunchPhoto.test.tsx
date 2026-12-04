import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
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
const { ImageCompressError } = await import("@/lib/base/image-compress");
const { SCHEDULE_BRANCH } =
  await import("@/test/msw/project/schedule-settings-fixtures");
const { fastUser } = await import("../manage/roster/roster-test-queries");
const { renderSchedulePage } = await import("../schedule-test-support");

const SCHEDULE = "/schedule/my?tab=schedule";
const PHOTO_PATH = "punch-photos/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";
const photoFile = () =>
  new File([Uint8Array.of(255, 216, 255)], "punch.jpg", {
    type: "image/jpeg",
  });

/** 打卡區的隱藏選檔欄(`usePunchPhoto`)。 */
const photoInput = (): HTMLInputElement => {
  const input = document.querySelector<HTMLInputElement>(
    "[data-punch-photo-input]",
  );
  if (input === null) {
    throw new Error("找不到選照片的欄位");
  }
  return input;
};

const todayCard = () =>
  waitFor(() => {
    const found = document.querySelector<HTMLElement>(
      '[data-punch-card="my-entry-2026-11-05"]',
    );
    if (found === null) {
      throw new Error("找不到今天的卡片");
    }
    return found;
  });

/**
 * 我的班表的打卡照片(客戶回饋 2026-12 第 7 節):這家店的規則「打卡需上傳照片」開著
 * (`punchPhotoOrgIds`)→ 按 [打上班卡] 先選照片,壓縮(最長邊 1600px、0.8、2MB)後以 `PUNCH_PHOTO`
 * 上傳,再帶路徑打卡;壓縮失敗有提示且不打卡。規則關著照舊直接打卡(其他測試)。
 */
describe("我的班表 → 打卡照片", () => {
  beforeEach(() => {
    // 預覽對話框的本機網址:jsdom 的 File 不是 node 的 Blob,換成固定網址
    jest.spyOn(URL, "createObjectURL").mockReturnValue("blob:punch-preview");
    jest.spyOn(URL, "revokeObjectURL").mockReturnValue();
    upload.mockReset();
  });

  afterEach(() => {
    globalThis.localStorage.clear();
  });

  it("規則開著:先選照片 → 壓縮上傳(PUNCH_PHOTO)→ 預覽確認 → 帶照片路徑打卡", async () => {
    upload.mockResolvedValue({
      path: PHOTO_PATH,
      name: "punch.jpg",
      size: 64_000,
      contentType: "image/jpeg",
    });
    const user = fastUser();
    const { myFake } = renderSchedulePage({
      path: SCHEDULE,
      my: { punchPhotoOrgIds: [SCHEDULE_BRANCH.id] },
    });
    const card = await todayCard();
    await user.click(within(card).getByText("打上班卡"));
    // 還沒選照片:不打卡
    expect(myFake.punches).toEqual([]);
    await user.upload(photoInput(), photoFile());
    // 上傳完先預覽(SC-66):按 [打卡] 才送出
    const dialog = await screen.findByRole("dialog", { name: "確認打卡照片" });
    expect(within(dialog).getByRole("img")).toHaveAttribute(
      "src",
      "blob:punch-preview",
    );
    expect(myFake.punches).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "打卡" }));
    await waitFor(() => {
      expect(myFake.punches).toEqual([
        {
          type: "in",
          entryId: "my-entry-2026-11-05",
          photoPath: PHOTO_PATH,
        },
      ]);
    });
    expect(upload).toHaveBeenCalledWith(expect.any(File), "PUNCH_PHOTO", {
      compress: { maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024 },
    });
  });

  it("預覽時按 [取消]:不打卡;[重拍] 重新選檔", async () => {
    upload.mockResolvedValue({
      path: PHOTO_PATH,
      name: "punch.jpg",
      size: 64_000,
      contentType: "image/jpeg",
    });
    const user = fastUser();
    const { myFake } = renderSchedulePage({
      path: SCHEDULE,
      my: { punchPhotoOrgIds: [SCHEDULE_BRANCH.id] },
    });
    const card = await todayCard();
    await user.click(within(card).getByText("打上班卡"));
    await user.upload(photoInput(), photoFile());
    const dialog = await screen.findByRole("dialog", { name: "確認打卡照片" });
    const click = jest.spyOn(photoInput(), "click");
    await user.click(within(dialog).getByRole("button", { name: "重拍" }));
    expect(click).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(myFake.punches).toEqual([]);
  });

  it("讀不出圖片:提示換一張,不打卡", async () => {
    upload.mockRejectedValue(new ImageCompressError("decode"));
    const user = fastUser();
    const { myFake } = renderSchedulePage({
      path: SCHEDULE,
      my: { punchPhotoOrgIds: [SCHEDULE_BRANCH.id] },
    });
    const card = await todayCard();
    await user.click(within(card).getByText("打上班卡"));
    await user.upload(photoInput(), photoFile());
    expect(
      await screen.findByText("這個檔案讀不出圖片,請換一張照片"),
    ).toBeVisible();
    expect(myFake.punches).toEqual([]);
  });

  it("壓不進 2MB:提示照片太大,不打卡", async () => {
    upload.mockRejectedValue(new ImageCompressError("too-large"));
    const user = fastUser();
    const { myFake } = renderSchedulePage({
      path: SCHEDULE,
      my: { punchPhotoOrgIds: [SCHEDULE_BRANCH.id] },
    });
    const card = await todayCard();
    await user.click(within(card).getByText("打上班卡"));
    await user.upload(photoInput(), photoFile());
    expect(
      await screen.findByText("照片太大,壓縮後仍超過 2MB,請換一張照片"),
    ).toBeVisible();
    expect(myFake.punches).toEqual([]);
  });

  it("規則只在別家店開著:這家店的班直接打卡,不選照片", async () => {
    const user = fastUser();
    const { myFake } = renderSchedulePage({
      path: SCHEDULE,
      my: { punchPhotoOrgIds: ["org-other-store"] },
    });
    const card = await todayCard();
    await user.click(within(card).getByText("打上班卡"));
    await waitFor(() => {
      expect(myFake.punches).toEqual([
        { type: "in", entryId: "my-entry-2026-11-05" },
      ]);
    });
    expect(upload).not.toHaveBeenCalled();
  });
});
