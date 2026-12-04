/**
 * 上傳用途的登記格式、底座預設值與合成(ADR-0010)。
 * 純常數與純函式,不依賴 Nest / GCS,也**不讀專案來源** —— 合成入口是 `upload-rules.ts`
 * (STRUCT-12 api 的固定入口之一:讀底座登記 + `project/upload-purposes.ts`)。
 * 專案登記檔只 import 這一支的型別與常數。
 */
import type { PermissionResolution } from "../permission/permission-resolver";

/**
 * 檔案放哪一顆 bucket(ADR-0010「visibility 是用途的衍生屬性,不另給參數」):
 * `private` = `GCS_BUCKET_PRIVATE`(預設,讀取現簽短效網址);
 * `public` = `GCS_BUCKET_PUBLIC`(公開讀,回穩定 URL,供 CDN / og:image)。
 */
export type UploadVisibility = "private" | "public";

/** 圖片類用途的預設大小上限 2MB(ADR-0010)。 */
export const MAX_IMAGE_UPLOAD_BYTES = 2 * 1024 * 1024;

/** 附件類用途的大小上限 20MB(文件與壓縮檔本來就比圖片大)。 */
export const MAX_ATTACHMENT_UPLOAD_BYTES = 20 * 1024 * 1024;

/** 上傳網址的預設效期 10 分鐘(ADR-0010);讀取網址的預設效期另由 `GCS_SIGNED_URL_TTL` 決定。 */
export const UPLOAD_URL_TTL_MS = 10 * 60 * 1000;

/** 圖片檔型 → 副檔名(ADR-0010 的 PNG / JPG,加上 webp);用途沒給檔型時的預設值。 */
export const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/**
 * 附件的文件檔型 → 副檔名(pdf / doc / docx / xls / xlsx / zip)。
 * `application/x-zip-compressed` 是 Windows 上的瀏覽器對 `.zip` 申報的 content type,
 * 與 `application/zip` 同一種檔,一起收(副檔名相同)。
 */
export const DOCUMENT_EXTENSIONS: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
};

/**
 * 一筆上傳用途的登記。只有 `key` 必填,其餘沒設就用底座預設(見 `resolveUploadPurpose`):
 *
 * ```ts
 * {
 *   key: "SITE_PHOTO",
 *   pathPrefix: "site-photos",
 *   permissions: ["sample.module.create"],
 *   readUrlTtlMs: 5 * 60 * 1000,
 * }
 * ```
 */
export interface UploadPurposeDefinition {
  /** 用途 key(GraphQL `createUploadUrl` 的 `purpose`):大寫英數與底線,如 `ORG_LOGO`;底座與專案不可重複。 */
  key: string;
  /** bucket(預設 `private`)。 */
  visibility?: UploadVisibility;
  /**
   * 物件路徑前綴(不含 bucket;小寫英數與連字號,如 `org-logos`)。預設 = key 轉小寫、底線換連字號。
   * 兩個用途共用前綴時副檔名互相放寬,條件見 docs/concepts/storage-and-mail.md「路徑歸屬檢查」。
   */
  pathPrefix?: string;
  /** 允許的 content type(小寫)→ 存檔用的副檔名(預設 `IMAGE_EXTENSIONS`)。 */
  extensions?: Readonly<Record<string, string>>;
  /** 大小上限(bytes;預設 `MAX_IMAGE_UPLOAD_BYTES` 2MB)。 */
  maxBytes?: number;
  /**
   * 誰能要上傳票:持有其中任一權限(判斷語意同 PermissionGuard,含同層 wildcard)。
   * 與 `canUpload` 兩者都沒設 = 登入即可(預設);路徑能不能寫進資料另由寫入端的權限與 `isOwnedUploadPath` 把關。
   */
  permissions?: readonly string[];
  /** 權限清單表達不了的判斷(如「任一表單模組的 create / edit」);與 `permissions` 任一成立即可。 */
  canUpload?: (resolution: PermissionResolution) => boolean;
  /** 上傳網址效期(ms;預設 `UPLOAD_URL_TTL_MS` 10 分鐘)。 */
  uploadUrlTtlMs?: number;
  /** 私有檔讀取網址效期(ms;預設 `GCS_SIGNED_URL_TTL`)。共用前綴的用途要一致。 */
  readUrlTtlMs?: number;
}

/** 合成後的一筆用途:預設值都已補上(`readUrlTtlMs` 為 undefined = 用 `GCS_SIGNED_URL_TTL`)。 */
export interface ResolvedUploadPurpose {
  key: string;
  visibility: UploadVisibility;
  pathPrefix: string;
  extensions: Readonly<Record<string, string>>;
  maxBytes: number;
  permissions: readonly string[];
  canUpload: ((resolution: PermissionResolution) => boolean) | undefined;
  uploadUrlTtlMs: number;
  readUrlTtlMs: number | undefined;
}

/** 底座的用途 key(呼叫端寫 `BaseUploadPurpose.ORG_LOGO`,不寫字串)。 */
export const BaseUploadPurpose = {
  ORG_LOGO: "ORG_LOGO",
  /** 示範模組1 的封面圖:**公開** bucket,回穩定公開 URL。 */
  DEMO_COVER: "DEMO_COVER",
  /** 示範模組1 的附件:**私有** bucket,看時現簽。 */
  DEMO_ATTACHMENT: "DEMO_ATTACHMENT",
  /** 表單提交的上傳欄(`type: "upload"`):**私有** bucket,讀取走簽名網址與欄位權限。 */
  FORM_ATTACHMENT: "FORM_ATTACHMENT",
} as const;

const SAMPLE_ONE_WRITE = [
  "demo.sub.sample-one.create",
  "demo.sub.sample-one.edit",
] as const;

/**
 * 底座登記的用途。示範模組的封面與附件共用 `demo` 前綴:兩者落在不同的 bucket,
 * 把別種用途的路徑塞進另一個欄位只會指到不存在的物件(不會外洩)。
 * `FORM_ATTACHMENT` 的「誰能上傳」依執行期的表單模組判斷,由 `storage.resolver.ts` 的
 * `BASE_UPLOAD_CHECKS` 補上(要用 forms 的新增資格判準;放在這支會與資料層形成循環依賴)。
 */
export const BASE_UPLOAD_PURPOSES: readonly UploadPurposeDefinition[] = [
  {
    key: BaseUploadPurpose.ORG_LOGO,
    pathPrefix: "org-logos",
    // 商標同時出現在編輯組織與開通租戶兩個彈窗,任一權限即可
    permissions: [
      "system.org-manager.edit",
      "system.org-manager.tenant-ops.provision",
    ],
  },
  {
    key: BaseUploadPurpose.DEMO_COVER,
    visibility: "public",
    pathPrefix: "demo",
    permissions: SAMPLE_ONE_WRITE,
  },
  {
    key: BaseUploadPurpose.DEMO_ATTACHMENT,
    pathPrefix: "demo",
    extensions: { ...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS },
    maxBytes: MAX_ATTACHMENT_UPLOAD_BYTES,
    permissions: SAMPLE_ONE_WRITE,
  },
  {
    // 表單的上傳欄與示範模組的附件同一套檔型與上限
    key: BaseUploadPurpose.FORM_ATTACHMENT,
    pathPrefix: "form",
    extensions: { ...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS },
    maxBytes: MAX_ATTACHMENT_UPLOAD_BYTES,
  },
];

const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const PREFIX_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXTENSION_PATTERN = /^[a-z0-9]+$/;

/** `SITE_PHOTO` → `site-photo`(沒給前綴時的預設)。 */
export function defaultPathPrefixOf(key: string): string {
  return key.toLowerCase().replaceAll("_", "-");
}

function positiveIntegerOr(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`上傳用途 ${label} 必須是正整數:${String(value)}`);
  }
  return value;
}

/** 補上底座預設值並驗格式(格式不對即拋錯:api 起不來,不在第一次上傳才發現)。 */
export function resolveUploadPurpose(
  definition: UploadPurposeDefinition,
): ResolvedUploadPurpose {
  const { key } = definition;
  if (!KEY_PATTERN.test(key)) {
    throw new Error(`上傳用途 key 格式不對(大寫英數與底線):${key}`);
  }
  const pathPrefix = definition.pathPrefix ?? defaultPathPrefixOf(key);
  if (!PREFIX_PATTERN.test(pathPrefix)) {
    throw new Error(
      `上傳用途 ${key} 的前綴格式不對(小寫英數與連字號):${pathPrefix}`,
    );
  }
  const extensions = definition.extensions ?? IMAGE_EXTENSIONS;
  const entries = Object.entries(extensions);
  if (entries.length === 0) {
    throw new Error(`上傳用途 ${key} 至少要允許一種檔型`);
  }
  for (const [contentType, extension] of entries) {
    if (
      contentType !== contentType.toLowerCase() ||
      !EXTENSION_PATTERN.test(extension)
    ) {
      throw new Error(
        `上傳用途 ${key} 的檔型要小寫、副檔名只能英數:${contentType} → ${extension}`,
      );
    }
  }
  return {
    key,
    visibility: definition.visibility ?? "private",
    pathPrefix,
    extensions,
    maxBytes: positiveIntegerOr(
      definition.maxBytes,
      MAX_IMAGE_UPLOAD_BYTES,
      `${key}.maxBytes`,
    ),
    permissions: definition.permissions ?? [],
    canUpload: definition.canUpload,
    uploadUrlTtlMs: positiveIntegerOr(
      definition.uploadUrlTtlMs,
      UPLOAD_URL_TTL_MS,
      `${key}.uploadUrlTtlMs`,
    ),
    readUrlTtlMs:
      definition.readUrlTtlMs === undefined
        ? undefined
        : positiveIntegerOr(
            definition.readUrlTtlMs,
            definition.readUrlTtlMs,
            `${key}.readUrlTtlMs`,
          ),
  };
}

/**
 * 合成底座 + 專案登記:key 重複、共用前綴卻 bucket 或讀取效期不同 → 拋錯(api 起不來)。
 * 共用前綴的 bucket 要一致:前綴不帶 bucket,讀取網址與刪除都依前綴推回 bucket。
 */
export function composeUploadPurposes(
  base: readonly UploadPurposeDefinition[],
  project: readonly UploadPurposeDefinition[],
): ReadonlyMap<string, ResolvedUploadPurpose> {
  const purposes = new Map<string, ResolvedUploadPurpose>();
  for (const definition of [...base, ...project]) {
    const resolved = resolveUploadPurpose(definition);
    if (purposes.has(resolved.key)) {
      throw new Error(`上傳用途 key 重複:${resolved.key}`);
    }
    for (const other of purposes.values()) {
      if (
        other.pathPrefix === resolved.pathPrefix &&
        other.readUrlTtlMs !== resolved.readUrlTtlMs
      ) {
        throw new Error(
          `上傳用途 ${other.key} 與 ${resolved.key} 共用前綴 ${resolved.pathPrefix},讀取網址效期要一致`,
        );
      }
    }
    purposes.set(resolved.key, resolved);
  }
  return purposes;
}
