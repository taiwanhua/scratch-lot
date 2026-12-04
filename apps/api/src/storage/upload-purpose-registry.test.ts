import { describe, expect, it } from "@jest/globals";

import {
  BASE_UPLOAD_PURPOSES,
  DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MAX_ATTACHMENT_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  UPLOAD_URL_TTL_MS,
  composeUploadPurposes,
  defaultPathPrefixOf,
  resolveUploadPurpose,
} from "./upload-purpose-registry";
import {
  UPLOAD_PURPOSES,
  UploadPurpose,
  isOwnedUploadPath,
  isUploadPathOf,
  readUrlTtlOf,
  uploadRuleOf,
} from "./upload-rules";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

const canUpload = (): boolean => true;

describe("上傳用途登記(底座 + 專案合成,STRUCT-12 固定入口 upload-rules.ts)", () => {
  it("只給 key 時全部用底座預設:私有、key 轉小寫連字號、圖片、2MB、登入即可、上傳 10 分鐘、讀取用 GCS_SIGNED_URL_TTL", () => {
    expect(resolveUploadPurpose({ key: "SITE_PHOTO" })).toEqual({
      key: "SITE_PHOTO",
      visibility: "private",
      pathPrefix: "site-photo",
      extensions: IMAGE_EXTENSIONS,
      maxBytes: MAX_IMAGE_UPLOAD_BYTES,
      permissions: [],
      canUpload: undefined,
      uploadUrlTtlMs: UPLOAD_URL_TTL_MS,
      readUrlTtlMs: undefined,
    });
    expect(defaultPathPrefixOf("A_B_C")).toBe("a-b-c");
  });

  it("每一項都可由登記覆寫", () => {
    const resolved = resolveUploadPurpose({
      key: "RECEIPT_SCAN",
      visibility: "public",
      pathPrefix: "receipt-scans",
      extensions: { "application/pdf": "pdf" },
      maxBytes: 5 * 1024 * 1024,
      permissions: ["x.y.create"],
      canUpload,
      uploadUrlTtlMs: 60_000,
      readUrlTtlMs: 120_000,
    });
    expect(resolved).toEqual({
      key: "RECEIPT_SCAN",
      visibility: "public",
      pathPrefix: "receipt-scans",
      extensions: { "application/pdf": "pdf" },
      maxBytes: 5 * 1024 * 1024,
      permissions: ["x.y.create"],
      canUpload,
      uploadUrlTtlMs: 60_000,
      readUrlTtlMs: 120_000,
    });
  });

  it.each([
    ["key 不是大寫英數底線", { key: "site-photo" }],
    ["前綴有大寫", { key: "A", pathPrefix: "Bad" }],
    ["檔型大寫", { key: "A", extensions: { "IMAGE/PNG": "png" } }],
    ["沒有檔型", { key: "A", extensions: {} }],
    ["大小上限不是正整數", { key: "A", maxBytes: 0 }],
    ["上傳效期不是正整數", { key: "A", uploadUrlTtlMs: 1.5 }],
    ["讀取效期不是正整數", { key: "A", readUrlTtlMs: -1 }],
  ])("格式不對即拋錯:%s", (_case, definition) => {
    expect(() => resolveUploadPurpose(definition)).toThrow();
  });

  it("專案與底座 key 重複 → 拋錯(api 起不來)", () => {
    expect(() =>
      composeUploadPurposes(BASE_UPLOAD_PURPOSES, [{ key: "ORG_LOGO" }]),
    ).toThrow("上傳用途 key 重複:ORG_LOGO");
  });

  it("共用前綴卻讀取效期不同 → 拋錯", () => {
    expect(() =>
      composeUploadPurposes(
        [],
        [
          { key: "A", pathPrefix: "same" },
          { key: "B", pathPrefix: "same", readUrlTtlMs: 1000 },
        ],
      ),
    ).toThrow("讀取網址效期要一致");
  });

  it("底座用途的規則不變(商標 / 封面 2MB 圖片;附件 / 表單 20MB 圖片 + 文件)", () => {
    expect(uploadRuleOf(UploadPurpose.ORG_LOGO)).toEqual({
      extensions: IMAGE_EXTENSIONS,
      maxBytes: MAX_IMAGE_UPLOAD_BYTES,
    });
    expect(uploadRuleOf(UploadPurpose.FORM_ATTACHMENT)).toEqual({
      extensions: { ...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS },
      maxBytes: MAX_ATTACHMENT_UPLOAD_BYTES,
    });
    expect(UPLOAD_PURPOSES.get(UploadPurpose.DEMO_COVER)?.visibility).toBe(
      "public",
    );
    expect(() => uploadRuleOf("NOPE")).toThrow("上傳用途沒有登記:NOPE");
  });

  it("isUploadPathOf 只收該用途的前綴與副檔名;isOwnedUploadPath 收全部登記", () => {
    expect(
      isUploadPathOf(UploadPurpose.ORG_LOGO, `org-logos/${UUID}.png`),
    ).toBe(true);
    expect(isUploadPathOf(UploadPurpose.ORG_LOGO, `form/${UUID}.png`)).toBe(
      false,
    );
    expect(
      isUploadPathOf(UploadPurpose.ORG_LOGO, `org-logos/${UUID}.pdf`),
    ).toBe(false);
    expect(isUploadPathOf("NOPE", `org-logos/${UUID}.png`)).toBe(false);
    expect(isOwnedUploadPath(`form/${UUID}.pdf`)).toBe(true);
  });

  it("沒設讀取效期的前綴回 undefined(用 GCS_SIGNED_URL_TTL)", () => {
    expect(readUrlTtlOf(`org-logos/${UUID}.png`)).toBeUndefined();
  });
});
