/**
 * 上傳規則(ADR-0010):可上傳的檔型、大小上限、物件路徑的長相、用途 → bucket 可見性、效期與誰能上傳。
 * **STRUCT-12 api 的固定入口之一**:合成底座登記(`upload-purpose-registry.ts`)與專案登記
 * (`project/upload-purposes.ts`);底座其他地方只 import 這一支,不直接讀專案來源。
 * 純常數與純函式,不依賴 Nest / GCS —— resolver 的 input model 與 StorageService 共用同一份,
 * 也讓 orgs 票驗 `logoPath` 時 import 得到 `isOwnedUploadPath`。
 */
import { PROJECT_UPLOAD_PURPOSES } from "../project/upload-purposes";
import {
  BASE_UPLOAD_PURPOSES,
  type ResolvedUploadPurpose,
  composeUploadPurposes,
} from "./upload-purpose-registry";

/**
 * `UploadPurpose`:底座的上傳用途 key(GraphQL 的 `purpose` 是字串,專案可登記自己的用途);
 * 底座的呼叫端寫 `UploadPurpose.ORG_LOGO`,不寫字串。
 */
export {
  BaseUploadPurpose as UploadPurpose,
  DOCUMENT_EXTENSIONS,
  IMAGE_EXTENSIONS,
  MAX_ATTACHMENT_UPLOAD_BYTES,
  MAX_IMAGE_UPLOAD_BYTES,
  UPLOAD_URL_TTL_MS,
  type ResolvedUploadPurpose,
  type UploadPurposeDefinition,
  type UploadVisibility,
} from "./upload-purpose-registry";

/** 底座 + 專案合成後的全部用途(key 重複、格式不對 → 載入即拋錯,api 起不來)。 */
export const UPLOAD_PURPOSES: ReadonlyMap<string, ResolvedUploadPurpose> =
  composeUploadPurposes(BASE_UPLOAD_PURPOSES, PROJECT_UPLOAD_PURPOSES);

/** 一個用途的上傳規則:允許的檔型與大小上限(兩者都是**依用途**,不是全站一套)。 */
export interface UploadRule {
  /** 允許的 content type(小寫)→ 存檔用的副檔名。 */
  extensions: Readonly<Record<string, string>>;
  /** 大小上限(bytes)。 */
  maxBytes: number;
}

/** 查一個用途;沒登記回 undefined(`createUploadUrl` 回 `UPLOAD_REJECTED`)。 */
export function uploadPurposeOf(
  purpose: string,
): ResolvedUploadPurpose | undefined {
  return UPLOAD_PURPOSES.get(purpose);
}

/** 已登記用途的上傳規則(底座程式查自己的用途用;沒登記即拋錯 —— 那是程式寫錯,不是使用者輸入)。 */
export function uploadRuleOf(purpose: string): UploadRule {
  const resolved = UPLOAD_PURPOSES.get(purpose);
  if (resolved === undefined) {
    throw new Error(`上傳用途沒有登記:${purpose}`);
  }
  return { extensions: resolved.extensions, maxBytes: resolved.maxBytes };
}

/** 用途 → 上傳規則(檔型與大小上限)。 */
export const UPLOAD_RULES: Readonly<Record<string, UploadRule>> =
  Object.fromEntries(
    [...UPLOAD_PURPOSES.values()].map((purpose) => [
      purpose.key,
      { extensions: purpose.extensions, maxBytes: purpose.maxBytes },
    ]),
  );

const UUID_PATTERN =
  "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * 每個前綴各自的副檔名白名單(共用同一個前綴的用途取聯集,如 `demo` = 封面 + 附件)。
 * 不取全站聯集 —— 否則放寬附件的副檔名會連帶讓 `org-logos/<uuid>.zip` 通過歸屬驗證。
 */
function extensionsByPrefix(): Map<string, Set<string>> {
  const byPrefix = new Map<string, Set<string>>();
  for (const purpose of UPLOAD_PURPOSES.values()) {
    const extensions = byPrefix.get(purpose.pathPrefix) ?? new Set<string>();
    for (const extension of Object.values(purpose.extensions)) {
      extensions.add(extension);
    }
    byPrefix.set(purpose.pathPrefix, extensions);
  }
  return byPrefix;
}

const OWNED_UPLOAD_PATH = new RegExp(
  [...extensionsByPrefix()]
    .map(
      ([prefix, extensions]) =>
        String.raw`^${prefix}/${UUID_PATTERN}\.(${[...extensions].join("|")})$`,
    )
    .join("|"),
);

/**
 * 這個物件路徑是不是本 API 自己簽出來的(前綴 + uuid + 該前綴允許的副檔名)。
 * 用途:寫入 `orgs.logoPath`、`demo_items_one.coverPath` / `attachmentPath` 這類
 * 「由前端回傳路徑」的欄位前先驗,不讓呼叫端把任意 bucket 物件塞進 DB
 * (updateOrg / provisionTenant、示範模組1)。
 */
export function isOwnedUploadPath(path: string): boolean {
  return OWNED_UPLOAD_PATH.test(path);
}

/**
 * 這個路徑是不是某個用途簽出來的(前綴 + uuid + **該用途**允許的副檔名)。
 * 比 `isOwnedUploadPath` 嚴:專案欄位只收自己用途的檔時用(如某個欄位只收 `SITE_PHOTO` 的路徑)。
 */
export function isUploadPathOf(purpose: string, path: string): boolean {
  const resolved = UPLOAD_PURPOSES.get(purpose);
  if (resolved === undefined) {
    return false;
  }
  const extensions = [...new Set(Object.values(resolved.extensions))];
  return new RegExp(
    String.raw`^${resolved.pathPrefix}/${UUID_PATTERN}\.(${extensions.join("|")})$`,
  ).test(path);
}

/** 路徑前綴 → 讀取網址效期(ms;沒設的用途不列,用 `GCS_SIGNED_URL_TTL`)。合成時已驗共用前綴一致。 */
const READ_TTL_BY_PREFIX: ReadonlyMap<string, number> = new Map(
  [...UPLOAD_PURPOSES.values()].flatMap((purpose) =>
    purpose.readUrlTtlMs === undefined
      ? []
      : [[purpose.pathPrefix, purpose.readUrlTtlMs] as const],
  ),
);

/** 這個路徑的讀取網址效期(用途有登記才回;沒有 = 用 `GCS_SIGNED_URL_TTL`)。 */
export function readUrlTtlOf(path: string): number | undefined {
  return READ_TTL_BY_PREFIX.get(path.slice(0, path.indexOf("/")));
}
