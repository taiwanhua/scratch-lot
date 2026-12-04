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
const { setupFakeViewport } = await import("@/test/viewport");
const { makeupPunchFormWorld } =
  await import("@/test/msw/project/schedule-makeup-punch-fixtures");
const { punchPhotoUrlOf } =
  await import("@/test/msw/project/schedule-attendance-handlers");
const { fastUser, findButton, findOption } =
  await import("../manage/roster/roster-test-queries");
const { renderSchedulePage } = await import("../schedule-test-support");

setupFakeViewport();

const BY_STORE = "/schedule/attendance?tab=store&date=2026-11-04";
const MAKEUP_CREATE =
  "/schedule/attendance/create-page/makeup_punch?at=2026-11-03T01:02:00.000Z&org=org-store&type=in";
const FORM_PHOTO: UploadedFile = {
  path: "form/6a1f2c3d-4b5e-4f60-8a71-92b3c4d5e6f7.jpg",
  name: "punch.jpg",
  size: 64_000,
  contentType: "image/jpeg",
};

const photoInput = (): HTMLInputElement => {
  const input = document.querySelector<HTMLInputElement>(
    "[data-punch-photo-input]",
  );
  if (input === null) {
    throw new Error("找不到選照片的欄位");
  }
  return input;
};

/**
 * 出勤紀錄的打卡照片(客戶回饋 2026-12 第 7 節、M-7、W2):上、下班時間旁的照片圖示點開看圖
 * (讀取網址由 api 簽);補打卡申請的「照片」在那家店規則開著時必填,壓縮後存成申請單的附件。
 */
describe("出勤紀錄 → 打卡照片", () => {
  beforeEach(() => {
    upload.mockReset();
  });

  it("依分店(日):有照片的上班時間旁有圖示,點開對話框才要讀取網址並顯示照片", async () => {
    const user = fastUser();
    const { attendanceFake } = renderSchedulePage({ path: BY_STORE });
    const button = await screen.findByRole("button", {
      name: "上班 14:22 的打卡照片",
    });
    // 沒附照片的卡沒有圖示
    expect(
      screen.queryAllByRole("button", { name: /的打卡照片$/ }),
    ).toHaveLength(1);
    // 沒點開前不向 api 要網址
    expect(attendanceFake.inputs.photoUrls).toEqual([]);
    await user.click(button);
    const dialog = await screen.findByRole("dialog", {
      name: "上班 14:22 的打卡照片",
    });
    const image = await within(dialog).findByRole("img", {
      name: "上班 14:22 的打卡照片",
    });
    expect(image).toHaveAttribute(
      "src",
      punchPhotoUrlOf("e-wang-2026-11-04-in"),
    );
    expect(attendanceFake.inputs.photoUrls).toEqual(["e-wang-2026-11-04-in"]);
  });

  it("補打卡新增頁:店的規則開著 → 照片必填;沒附擋下,附了(表單附件、同樣壓縮)才送出", async () => {
    upload.mockResolvedValue(FORM_PHOTO);
    const user = fastUser();
    const { formsFake } = renderSchedulePage({
      path: MAKEUP_CREATE,
      forms: makeupPunchFormWorld(),
      attendance: { photoRequiredOrgIds: ["org-store"] },
    });
    expect(await screen.findByText("照片 *")).toBeInTheDocument();
    await user.click(await screen.findByRole("combobox", { name: /對應排班/ }));
    await user.click(await findOption("沒有排班(臨時代班)"));
    await user.click(screen.getByRole("combobox", { name: /原因/ }));
    await user.click(await findOption("忘記打卡"));
    await user.click(await findButton("送出"));
    expect(await screen.findByText("請上傳照片")).toBeInTheDocument();
    expect(formsFake.inputs.createAndSubmitFormSubmission).toEqual([]);

    await user.click(await findButton("選擇照片"));
    await user.upload(
      photoInput(),
      new File([Uint8Array.of(255, 216, 255)], "punch.jpg", {
        type: "image/jpeg",
      }),
    );
    expect(await screen.findByText("punch.jpg")).toBeInTheDocument();
    expect(upload).toHaveBeenCalledWith(expect.any(File), "FORM_ATTACHMENT", {
      compress: { maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024 },
    });
    await user.click(await findButton("送出"));
    await waitFor(() => {
      expect(formsFake.inputs.createAndSubmitFormSubmission).toHaveLength(1);
    });
    expect(
      formsFake.inputs.createAndSubmitFormSubmission[0]?.values,
    ).toMatchObject({ entry: "none", photo: FORM_PHOTO });
  });

  it("補打卡新增頁:店的規則關著 → 照片選填,不附照樣送出", async () => {
    const user = fastUser();
    const { formsFake } = renderSchedulePage({
      path: MAKEUP_CREATE,
      forms: makeupPunchFormWorld(),
    });
    expect(
      await screen.findByText("選填;這家店規定打卡要附照片時必填"),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole("combobox", { name: /對應排班/ }));
    await user.click(await findOption("沒有排班(臨時代班)"));
    await user.click(screen.getByRole("combobox", { name: /原因/ }));
    await user.click(await findOption("忘記打卡"));
    await user.click(await findButton("送出"));
    await waitFor(() => {
      expect(formsFake.inputs.createAndSubmitFormSubmission).toHaveLength(1);
    });
    expect(
      formsFake.inputs.createAndSubmitFormSubmission[0]?.values,
    ).toMatchObject({ photo: null });
  });
});
