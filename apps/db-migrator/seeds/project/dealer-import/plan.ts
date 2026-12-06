/**
 * 甲類批次匯入的資料檔(`import-dealers` 指令;用法見 `command.ts`)。
 *
 * 客戶給的名單(Excel 等)由操作者或 agent 先轉成這個形狀的 JSON 檔:**檔案含經銷商個資**,只放操作者自己的電腦,
 * 不進 repo、不貼進對話。這裡只驗格式(與 api 同一套規則:`apps/api/src/project/lottery/dealers/dealer-validation.ts`),
 * 唯一性、權限、農會是否啟用仍由 api 判斷。
 */
import {
  DEALER_TEXT_LIMITS,
  FARM_ASSOCIATION_TEXT_LIMITS,
} from "@repo/domain/project/lottery";

/** 要建的農會(經銷商管理 → 農會;規格 5.6)。重跑時以名稱找回,已存在就沿用、不改。 */
export interface DealerImportFarmAssociation {
  name: string;
  note: string | null;
}

/** 要建的甲類(規格 5.2)。日期 `YYYY-MM-DD`(以租戶時區那一天 00:00 寫入)。 */
export interface DealerImportClassADealer {
  /** 證號 8 碼數字(租戶內唯一;重跑時以它找回,已存在就跳過、不改它的資料) */
  licenseNo: string;
  name: string;
  /** 身分證字號(1 英文字母 + 9 碼數字;租戶內經銷商之間唯一) */
  nationalId: string;
  licenseApprovedOn: string;
  licenseExpiresOn: string;
  birthday: string | null;
  phone: string | null;
  mobile: string | null;
  mailingAddress: string | null;
  /** 綁定的農會(名稱,須在 `farmAssociations` 內);沒有就 null */
  farmAssociation: string | null;
  note: string | null;
}

export interface DealerImportPlan {
  farmAssociations: DealerImportFarmAssociation[];
  classADealers: DealerImportClassADealer[];
}

const LICENSE_NO = /^\d{8}$/;
const NATIONAL_ID = /^[A-Z]\d{9}$/;
const DIGITS = /^\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fail(path: string, rule: string): never {
  throw new Error(`匯入資料 ${path} ${rule}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown, path: string): unknown[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    fail(path, "必須是陣列");
  }
  return value;
}

/** 選填文字:缺席、null、空白 = null;有值時長度不超過 `max`。 */
function optionalText(
  value: unknown,
  path: string,
  max: number,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    fail(path, "必須是字串");
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  if (trimmed.length > max) {
    fail(path, `超過 ${String(max)} 字`);
  }
  return trimmed;
}

function requiredText(value: unknown, path: string, max: number): string {
  const result = optionalText(value, path, max);
  if (result === null) {
    fail(path, "必填");
  }
  return result;
}

function matching(value: string, pattern: RegExp, path: string, rule: string) {
  if (!pattern.test(value)) {
    fail(path, rule);
  }
  return value;
}

function optionalDigits(
  value: unknown,
  path: string,
  max: number,
): string | null {
  const result = optionalText(value, path, max);
  return result === null ? null : matching(result, DIGITS, path, "只能是數字");
}

function date(value: unknown, path: string): string {
  return matching(
    requiredText(value, path, 10),
    DATE,
    path,
    "必須是 YYYY-MM-DD",
  );
}

/** 重複時只報位置(第幾筆),不印出值:身分證字號是個資。 */
function unique(values: readonly string[], path: string): void {
  const seen = new Map<string, number>();
  for (const [at, value] of values.entries()) {
    const first = seen.get(value);
    if (first !== undefined) {
      fail(path, `第 ${String(first)} 筆與第 ${String(at)} 筆重複`);
    }
    seen.set(value, at);
  }
}

function parseFarmAssociation(
  raw: unknown,
  path: string,
): DealerImportFarmAssociation {
  if (!isRecord(raw)) {
    fail(path, "必須是物件");
  }
  return {
    name: requiredText(
      raw.name,
      `${path}.name`,
      FARM_ASSOCIATION_TEXT_LIMITS.name,
    ),
    note: optionalText(
      raw.note,
      `${path}.note`,
      FARM_ASSOCIATION_TEXT_LIMITS.note,
    ),
  };
}

function parseClassADealer(
  raw: unknown,
  path: string,
  farmNames: ReadonlySet<string>,
): DealerImportClassADealer {
  if (!isRecord(raw)) {
    fail(path, "必須是物件");
  }
  const licenseNo = matching(
    requiredText(raw.licenseNo, `${path}.licenseNo`, 20),
    LICENSE_NO,
    `${path}.licenseNo`,
    "必須是 8 碼數字",
  );
  const nationalId = matching(
    requiredText(raw.nationalId, `${path}.nationalId`, 20).toUpperCase(),
    NATIONAL_ID,
    `${path}.nationalId`,
    "必須是 1 個英文字母 + 9 碼數字",
  );
  const birthday =
    raw.birthday === undefined || raw.birthday === null
      ? null
      : date(raw.birthday, `${path}.birthday`);
  const farmAssociation = optionalText(
    raw.farmAssociation,
    `${path}.farmAssociation`,
    FARM_ASSOCIATION_TEXT_LIMITS.name,
  );
  if (farmAssociation !== null && !farmNames.has(farmAssociation)) {
    fail(
      `${path}.farmAssociation`,
      `的「${farmAssociation}」不在 farmAssociations 內`,
    );
  }
  return {
    licenseNo,
    name: requiredText(raw.name, `${path}.name`, DEALER_TEXT_LIMITS.name),
    nationalId,
    licenseApprovedOn: date(raw.licenseApprovedOn, `${path}.licenseApprovedOn`),
    licenseExpiresOn: date(raw.licenseExpiresOn, `${path}.licenseExpiresOn`),
    birthday,
    phone: optionalDigits(raw.phone, `${path}.phone`, DEALER_TEXT_LIMITS.phone),
    mobile: optionalDigits(
      raw.mobile,
      `${path}.mobile`,
      DEALER_TEXT_LIMITS.mobile,
    ),
    mailingAddress: optionalText(
      raw.mailingAddress,
      `${path}.mailingAddress`,
      DEALER_TEXT_LIMITS.mailingAddress,
    ),
    farmAssociation,
    note: optionalText(raw.note, `${path}.note`, DEALER_TEXT_LIMITS.note),
  };
}

/** 驗匯入資料(JSON 檔讀進來的值)並正規化;任何一欄不合就丟錯,此時還沒有呼叫 api。 */
export function parseDealerImportPlan(raw: unknown): DealerImportPlan {
  if (!isRecord(raw)) {
    fail("", "必須是物件");
  }
  const farmAssociations = list(raw.farmAssociations, "farmAssociations").map(
    (item, at) => parseFarmAssociation(item, `farmAssociations[${String(at)}]`),
  );
  unique(
    farmAssociations.map((item) => item.name),
    "farmAssociations 的 name",
  );
  const farmNames = new Set(farmAssociations.map((item) => item.name));
  const classADealers = list(raw.classADealers, "classADealers").map(
    (item, at) =>
      parseClassADealer(item, `classADealers[${String(at)}]`, farmNames),
  );
  unique(
    classADealers.map((dealer) => dealer.licenseNo),
    "classADealers 的 licenseNo",
  );
  unique(
    classADealers.map((dealer) => dealer.nationalId),
    "classADealers 的 nationalId",
  );
  return { farmAssociations, classADealers };
}
