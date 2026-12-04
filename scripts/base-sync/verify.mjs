/**
 * `verify`:唯讀。升級完成(merge 已提交)後,核對專案的改動是否已被新底座包含,產出 Markdown 報告
 * (操作正本:docs/deployment.md「底座首次接軌與版本升級」的升級後檢查)。報告頂端另計全樹的未歸類路徑,七節:
 *
 *   1. 非專案、非混合路徑(common / published-data / unknown)與新底座 tag 仍不同的檔案:沒回收到、漂移或改寫已發布資料
 *      (含固定組裝入口與底座文件:專案只改 project/ 來源)
 *   2. 所有客製替換登記:頁面替換、help 替換、專案表單模組的 options / pageOverrides
 *   3. 同一個 collection + key 同時宣告在底座 seed 與專案 seed(無法解析的 key 另列一類、不計入結果)
 *   4. 專案路徑內與底座同名或同匯出名稱的檔案
 *   5. 共用與混合路徑相對底座新增的行裡出現專案字樣(詞表見 projectTermsOf;contribute 以同一份詞表擋下)
 *   6. 值行檔在容許的值行以外與底座不同(VALUE_LINE_RULES)
 *   7. 專案 skill 的名稱沒以 slug 開頭,或 `.claude/skills/` 與 `.agents/skills/` 沒成對
 *
 * 「底座」一律取新底座 tag 的 commit,「專案」一律取專案已提交的 HEAD;不讀工作樹、不 fetch、不寫任何 ref。
 * tag 取自 upgrade 存的 `refs/base/releases/<tag>`,且 HEAD 必須已包含它。任一節有項目即 exit 1,人只判讀例外。
 *
 * 第 2–4 節是靜態文字掃描,不執行專案的 TypeScript(seed 組裝要 tsx 與已安裝的依賴,且本工具只執行 git / gh;
 * 正式組裝 `seeds/registry.ts` 在載入時就拒絕底座與專案撞 key,CI 已涵蓋,verify 補的是它看不到的寫法)。
 * 各節的漏報 / 誤報範圍:
 *   1. 混合路徑不列(另以 inspect 的 mixed 清單核對);沒有誤報,差異即項目
 *   2. 只認上述三種登記;spread、變數等讀不懂的寫法照列為「無法靜態解析」(多列,不漏列)
 *   3. key 只解析字串、常數(跨檔、可組合,含 src/seed/ 執行器的常數)、常數物件的成員(`KEYS.viewPage`)、
 *      `${常數}` 樣板、`permissionKey()`,以及 formModuleDeclaration() 依 helper 本身宣告推導的頁面 / 權限 key;
 *      常數可來自 import(相對路徑與 `@repo/<套件>/<子路徑>`,含別名與 `export * from`)。其他寫法在專案端另列
 *      「無法解析的 key」(不算撞 key、不計入結果)、底座端只計數。測試檔(`*.test.*`)不是宣告,不掃。
 *      key 是查不到值的 PascalCase 單一名稱時當型別註記略過(全大寫常數照列)。
 *      collection 由 nodes / permissions 陣列、formModuleDeclaration() 或所在 set
 *      的 collection 判定,讀不出時只比 key(可能誤報)。推導出的 wildcard 權限與 data_scope_targets 不另比
 *      (由模組 key 涵蓋);未被 import 的 revisions 快照不算目前宣告(漏報其中的 key)
 *   4. 只比 project/ 路徑的程式檔(不含成對固定來源:STRUCT-12 列的、底座 tag 在 project/ 路徑帶的檔與它們的測試;
 *      專案值與 seed / migration)與底座 common 程式檔的檔名(不含 index)與具名匯出(不含 default、不含字串裡的範例)。
 *      慣例檔名(CONVENTIONAL_STEMS)只在底座同名檔位於對應路徑(去掉 project/ 或換成 base/)時才列;
 *      `*-error.ts` 匯出的 `…Error` 錯誤 helper 與底座各模組 `*-error.ts` 同名不列;模組慣例常數(CONVENTIONAL_EXPORTS,
 *      底座在 packages/ 匯出同名時照列)與測試輔助檔(`*test-support*` / `*fixtures*`)對底座測試輔助的同名匯出不列。常見名稱仍可能誤報,
 *      改名後的重複會漏報
 *   5. 生成產物(GENERATED_PATHS)不掃,改由產物的來源命中(產物與來源一致由 CI 的 GQL-05 重產比對把關);
 *      依賴宣告(package.json)的 exports / typesVersions 裡子路徑與目標都在 project/ 的項目不掃(只略過整行
 *      都屬於該項目的行,與別的項目同一行就照掃),其餘行照掃
 * Figma 稽核與 CI 不在本指令內。
 */
import { spawnSync } from "node:child_process";
import { existsSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { GENERATED_PATHS, classifyPath, skillOf } from "./classify.mjs";
import { fail } from "./errors.mjs";
import {
  diffFiles,
  git,
  isAncestor,
  requireRepositoryRoot,
  resolveRef,
  runGit,
} from "./git.mjs";
import { isTagName, loadProject } from "./identity.mjs";

const RELEASE_PREFIX = "refs/base/releases/";

export const PAGE_REPLACEMENTS =
  "apps/admin/src/app/project/page-replacements.ts";
export const PROJECT_MODULE_PAGES =
  "apps/admin/src/app/project/module-pages.ts";
export const HELP_REPLACEMENTS =
  "apps/admin/src/md/module-help/project/replacements/";
const BASE_SEEDS = "apps/db-migrator/seeds/base/";
const PROJECT_SEEDS = "apps/db-migrator/seeds/project/";
const SEED_RUNTIME = "apps/db-migrator/src/seed/";

const CODE_FILE = /\.[cm]?[jt]sx?$/;

/**
 * 第 4 節不比的專案檔:STRUCT-12 的專案固定來源(檔名本來就與底座那一份成對)、專案值(project-config)、
 * 以及 seed / migration(資料,不是程式;seed 由第 3 節比 key)。
 */
const PAIRED_PROJECT_SOURCES = new Set([
  PAGE_REPLACEMENTS,
  PROJECT_MODULE_PAGES,
  "apps/api/src/project/api-modules.ts",
  "apps/api/src/project/project.module.ts",
  "apps/api/src/project/database/registrations.ts",
  "apps/api/src/project/lookup-providers.ts",
  "apps/api/src/project/realtime-boards.ts",
  "apps/admin/src/app/project/realtime-signals.ts",
  "apps/api/src/project/user-preferences.ts",
  "apps/api/src/project/form-lifecycles.ts",
  "apps/api/src/project/notifications.ts",
  "apps/api/src/project/upload-purposes.ts",
  "apps/admin/src/app/project/url-state-inventory.ts",
  "apps/admin/src/mock/project/mock-world.ts",
  "packages/i18n/src/project/dynamic-keys.ts",
]);
const NOT_CODE_DUPLICATES = [
  /^packages\/project-config\/src\/project\//,
  /^apps\/db-migrator\/seeds\/project\//,
  /^apps\/db-migrator\/migrations\/project\//,
];
/**
 * 第 4 節的慣例檔名:底座本身每個模組 / 主題各放一份同名檔(資料登記、key 定義、測試夾具),
 * 專案照同一慣例另開一份不是重複。只有底座同名檔正好在專案檔的對應路徑(去掉 `project/` 或換成 `base/`)才列。
 */
const CONVENTIONAL_STEMS = new Set(["registration", "keys", "fixtures"]);
/**
 * 第 4 節的模組慣例常數:底座各模組各自宣告一份(分頁大小、稽核動作、遮罩字樣),專案模組照慣例另宣告不是重複。
 * 底座在共用套件(`packages/`)匯出同名時才是該共用的那份,照列。
 */
const CONVENTIONAL_EXPORTS = new Set([
  "DEFAULT_PAGE_SIZE",
  "MAX_PAGE_SIZE",
  "AUDIT_ACTIONS",
  "REDACTED",
]);
const SHARED_PACKAGE = /^packages\//;
/** 測試輔助檔(檔名或目錄含 `test-support` / `fixtures`)。 */
const TEST_HELPER_FILE = /(?:^|[/.-])(?:test-support|fixtures)(?:[/.-]|$)/;
/**
 * 底座的測試輔助:各測試各備一份的測試輔助檔與測試檔本身。`src/test/` 下是給人 import 的共用測試工具,
 * 專案另寫同名的一份是重複,不算在內(照列)。
 */
const isBaseTestHelper = (file) =>
  TEST_HELPER_FILE.test(file) || isTestFile(file);
/** 各模組自己的錯誤組裝檔(`<feature>-error.ts`,見 module scaffold)與其中的 `…Error` helper。 */
const ERROR_MODULE = /-error$/;
const ERROR_HELPER = /Error$/;

// ---------------------------------------------------------------- Git 讀取

const listTree = (root, commit) =>
  git(root, ["ls-tree", "-r", "-z", "--name-only", commit])
    .split("\0")
    .filter((file) => file !== "");

/** 一次讀多個 blob(`git cat-file --batch`);回傳 path → 文字內容。 */
function readBlobs(root, commit, files) {
  const contents = new Map();
  if (files.length === 0) return contents;
  const result = spawnSync("git", ["cat-file", "--batch"], {
    cwd: root,
    input: files.map((file) => `${commit}:${file}\n`).join(""),
    maxBuffer: 1024 * 1024 * 1024,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  if (result.error || result.status !== 0) fail("git cat-file 失敗");
  const out = result.stdout;
  let offset = 0;
  for (const file of files) {
    const end = out.indexOf(0x0a, offset);
    if (end === -1) fail("git cat-file 輸出不完整");
    const header = out.subarray(offset, end).toString("utf8").split(" ");
    offset = end + 1;
    if (header[1] === "missing") continue;
    const size = Number(header[2]);
    contents.set(file, out.subarray(offset, offset + size).toString("utf8"));
    offset += size + 1;
  }
  return contents;
}

// ---------------------------------------------------------------- 靜態掃描

const QUOTES = new Set(['"', "'", "`"]);
const OPEN = { "{": "}", "[": "]", "(": ")" };
const CLOSE = new Set(["}", "]", ")"]);

/** 跳過從 index 開始的字串字面值,回傳結束引號之後的位置。 */
function skipString(text, index) {
  const quote = text[index];
  let cursor = index + 1;
  while (cursor < text.length && text[cursor] !== quote) {
    cursor += text[cursor] === "\\" ? 2 : 1;
  }
  return cursor + 1;
}

/** 去掉註解(保留字串原樣與換行),之後的掃描不會被註解裡的範例誤導。 */
export function stripComments(text) {
  let out = "";
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    if (QUOTES.has(char)) {
      const end = skipString(text, index);
      out += text.slice(index, end);
      index = end;
    } else if (char === "/" && text[index + 1] === "/") {
      while (index < text.length && text[index] !== "\n") index += 1;
    } else if (char === "/" && text[index + 1] === "*") {
      const end = text.indexOf("*/", index + 2);
      const stop = end === -1 ? text.length : end + 2;
      out += text.slice(index, stop).replaceAll(/[^\n]/g, "");
      index = stop;
    } else {
      out += char;
      index += 1;
    }
  }
  return out;
}

/** text[open] 是左括號;回傳對應右括號的位置(找不到回 -1)。 */
function matchingClose(text, open) {
  const stack = [];
  let index = open;
  while (index < text.length) {
    const char = text[index];
    if (QUOTES.has(char)) {
      index = skipString(text, index);
      continue;
    }
    if (OPEN[char]) stack.push(OPEN[char]);
    else if (CLOSE.has(char)) {
      if (stack.pop() !== char) return -1;
      if (stack.length === 0) return index;
    }
    index += 1;
  }
  return -1;
}

/** 以頂層逗號切開陣列內容(括號、字串內的逗號不算)。 */
function splitTopLevel(inner) {
  const parts = [];
  let depth = 0;
  let start = 0;
  let index = 0;
  while (index < inner.length) {
    const char = inner[index];
    if (QUOTES.has(char)) {
      index = skipString(inner, index);
      continue;
    }
    if (OPEN[char]) depth += 1;
    else if (CLOSE.has(char)) depth -= 1;
    else if (char === "," && depth === 0) {
      parts.push(inner.slice(start, index));
      start = index + 1;
    }
    index += 1;
  }
  parts.push(inner.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/** 物件字面值 `{ … }` 只留頂層:巢狀括號的內容挖空,字串保留。 */
function topLevel(objectText) {
  const inner = objectText.slice(1, -1);
  let out = "";
  let depth = 0;
  let index = 0;
  while (index < inner.length) {
    const char = inner[index];
    if (QUOTES.has(char)) {
      const end = skipString(inner, index);
      if (depth === 0) out += inner.slice(index, end);
      index = end;
      continue;
    }
    if (OPEN[char]) {
      if (depth === 0) out += char;
      depth += 1;
    } else if (CLOSE.has(char)) {
      depth -= 1;
      if (depth === 0) out += char;
    } else if (depth === 0) {
      out += char;
    }
    index += 1;
  }
  return out;
}

const withoutStrings = (text) =>
  text.replaceAll(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');

/** 字串字面值(不含 `${}` 的樣板)→ 值;不是就回 null。 */
function literalValue(raw) {
  const match = /^(["'`])((?:\\.|(?!\1)[^\\])*)\1$/.exec(raw.trim());
  if (!match || (match[1] === "`" && match[2].includes("${"))) return null;
  return match[2];
}

/** 頂層屬性的值原文(只認 `name: value`,值以頂層逗號為界)。 */
function propertyValue(objectText, name) {
  for (const part of splitTopLevel(objectText.slice(1, -1))) {
    const match = new RegExp(`^${name}\\s*:\\s*([\\s\\S]*)$`).exec(part);
    if (match) return match[1].trim();
  }
  return null;
}

/** 找 `pattern`(結尾是左方括號)之後的陣列元素;找不到回 null。 */
function arrayElements(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return null;
  const open = match.index + match[0].length - 1;
  const close = matchingClose(text, open);
  if (close === -1) return null;
  return splitTopLevel(text.slice(open + 1, close));
}

const oneLine = (text) => text.replaceAll(/\s+/g, " ").trim();

// ---------------------------------------------------------------- 第 1 節

/** 第 1 節列的類別:專案路徑屬專案自己;混合路徑由 inspect 的 mixed 清單逐段核對,兩者不列。 */
const UNCONTRIBUTED_CATEGORIES = new Set([
  "common",
  "published-data",
  "unknown",
]);

function baseDifferences(differences) {
  return differences
    .map(({ path: file, status }) => ({
      path: file,
      status,
      category: classifyPath(file, status),
    }))
    .filter((file) => UNCONTRIBUTED_CATEGORIES.has(file.category));
}

// ---------------------------------------------------------------- 第 2 節

function pageReplacementItems(text) {
  const elements = arrayElements(
    stripComments(text),
    /\bprojectPageReplacements\b[^=]*=\s*\[/,
  );
  if (elements === null) {
    return [
      {
        kind: "頁面替換",
        key: null,
        path: PAGE_REPLACEMENTS,
        note: "讀不出 projectPageReplacements 清單,請人工判讀",
      },
    ];
  }
  return elements.map((element) => {
    const target = element.startsWith("{")
      ? literalValue(propertyValue(element, "target") ?? "")
      : null;
    return target === null
      ? {
          kind: "頁面替換",
          key: null,
          path: PAGE_REPLACEMENTS,
          note: `無法靜態解析的登記:${oneLine(element)}`,
        }
      : { kind: "頁面替換", key: target, path: PAGE_REPLACEMENTS, note: null };
  });
}

function formOptionItems(text) {
  const stripped = stripComments(text);
  const elements = arrayElements(stripped, /\bforms\s*:\s*\[/);
  if (elements === null) {
    return [
      {
        kind: "表單模組設定",
        key: null,
        path: PROJECT_MODULE_PAGES,
        note: "讀不出 forms 清單,請人工判讀",
      },
    ];
  }
  const items = [];
  for (const element of elements) {
    if (!element.startsWith("{")) {
      items.push({
        kind: "表單模組設定",
        key: null,
        path: PROJECT_MODULE_PAGES,
        note: `無法靜態解析的登記:${oneLine(element)}`,
      });
      continue;
    }
    const keys = withoutStrings(topLevel(element));
    const settings = ["options", "pageOverrides"].filter((name) =>
      new RegExp(`\\b${name}\\b`).test(keys),
    );
    if (settings.length === 0) continue;
    const moduleKey = literalValue(propertyValue(element, "moduleKey") ?? "");
    items.push({
      kind: "表單模組設定",
      key: moduleKey,
      path: PROJECT_MODULE_PAGES,
      note: moduleKey === null ? `moduleKey 無法靜態解析` : settings.join("、"),
    });
  }
  return items;
}

function customizationItems(headFiles, headBlobs) {
  const items = [];
  if (headBlobs.has(PAGE_REPLACEMENTS)) {
    items.push(...pageReplacementItems(headBlobs.get(PAGE_REPLACEMENTS)));
  }
  for (const file of headFiles) {
    if (!file.startsWith(HELP_REPLACEMENTS)) continue;
    const name = path.posix.basename(file);
    if (name === ".gitkeep") continue;
    items.push({
      kind: "help 替換",
      key: name.endsWith(".help.md") ? name.slice(0, -".help.md".length) : null,
      path: file,
      note: null,
    });
  }
  if (headBlobs.has(PROJECT_MODULE_PAGES)) {
    items.push(...formOptionItems(headBlobs.get(PROJECT_MODULE_PAGES)));
  }
  return items;
}

// ---------------------------------------------------------------- 第 3 節

/** 型別註記(`key: string;`)不是宣告。 */
const TYPE_KEYWORDS = new Set(["string", "number", "unknown", "never", "any"]);
/**
 * 型別名稱(PascalCase、含小寫字母;`key: RoleKey` 這種介面欄位的型別註記)。
 * 只在常數表查不到值時當型別略過;全大寫的 `SOME_KEY` 是常數慣例,查不到照列為無法解析。
 */
const TYPE_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** 常數物件的成員存取(`KEYS.viewPage`、`A.b.c`);常數表以攤平的路徑當名稱。 */
const MEMBER_PATH = /^[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)+$/;
const CONSTANT_DECLARATION =
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)(?:\s*:\s*[\w$.<>[\]| ]+)?\s*=\s*/g;
const KEY_PROPERTY = /(?<![\w$.])key\s*:\s*/g;
/** 宣告陣列的屬性名 → collection(模組宣告的形狀與推導,見 seeds/base/module-declaration.ts)。 */
const ARRAY_COLLECTIONS = { nodes: "modules", permissions: "permissions" };
/** 以呼叫參數宣告模組的 helper(seeds/base/form-module-declaration.ts)。 */
const MODULE_HELPERS = new Set(["formModuleDeclaration"]);
const UNKNOWN_COLLECTION = "?";

/** 字串內容換成空白(長度不變),供結構掃描:字串裡的括號、逗號不算。 */
function skeletonOf(text) {
  let out = "";
  let index = 0;
  while (index < text.length) {
    if (QUOTES.has(text[index])) {
      const end = Math.min(skipString(text, index), text.length);
      const length = end - index;
      out +=
        length >= 2
          ? `${text[index]}${" ".repeat(length - 2)}${text[end - 1]}`
          : text[index];
      index = end;
    } else {
      out += text[index];
      index += 1;
    }
  }
  return out;
}

/** 從 start 讀一個運算式,直到頂層的 `,` `;` 或右括號。 */
function readExpression(skeleton, text, start) {
  let depth = 0;
  let index = start;
  while (index < skeleton.length) {
    const char = skeleton[index];
    if (OPEN[char]) depth += 1;
    else if (CLOSE.has(char)) {
      if (depth === 0) break;
      depth -= 1;
    } else if ((char === "," || char === ";") && depth === 0) break;
    index += 1;
  }
  return text.slice(start, index).trim();
}

/** 往回找包住 index 的左括號位置;沒有回 -1。 */
function enclosingOpen(skeleton, index) {
  let depth = 0;
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const char = skeleton[cursor];
    if (CLOSE.has(char)) depth += 1;
    else if (OPEN[char]) {
      if (depth === 0) return cursor;
      depth -= 1;
    }
  }
  return -1;
}

/**
 * key 運算式 → 值:字串字面值、常數、`${常數}` 樣板、`permissionKey(模組, 動作)`(與 @repo/domain 同規則,以「.」相接)。
 * 常數物件的成員(`KEYS.viewPage`)以攤平的路徑查表。其他寫法(函式參數、表裡沒有的成員、外部套件的值、
 * 其他函式呼叫)回 null。
 */
export function resolveKeyExpression(expression, constants) {
  const raw = expression.trim().replace(/\s+as\s+const$/, "");
  const literal = /^(["'])((?:\\.|(?!\1)[^\\])*)\1$/.exec(raw);
  if (literal) return literal[2];
  if (raw.length >= 2 && raw.startsWith("`") && raw.endsWith("`")) {
    let isResolved = true;
    const value = raw.slice(1, -1).replaceAll(/\$\{([^}]*)\}/g, (_, inner) => {
      const part = resolveKeyExpression(inner, constants);
      if (part === null) isResolved = false;
      return part ?? "";
    });
    return isResolved ? value : null;
  }
  if (IDENTIFIER.test(raw)) return constants.get(raw) ?? null;
  if (MEMBER_PATH.test(raw)) {
    return constants.get(raw.replaceAll(/\s+/g, "")) ?? null;
  }
  const call = /^permissionKey\s*\(([\s\S]*)\)$/.exec(raw);
  if (call) {
    const args = splitTopLevel(call[1]);
    if (args.length !== 2) return null;
    const [moduleKey, action] = args.map((arg) =>
      resolveKeyExpression(arg, constants),
    );
    return moduleKey === null || action === null
      ? null
      : `${moduleKey}.${action}`;
  }
  return null;
}

const OBJECT_PROPERTY =
  /^(?:([A-Za-z_$][\w$]*)|(["'])([^"']*)\2)\s*:\s*([\s\S]*)$/;

/**
 * 物件字面值攤平成 `NAME.prop`(巢狀照接);簡寫屬性 `{ list }` 視為 `list: list`,spread 與方法略過
 * (spread 帶進來的成員不攤平,查不到就是無法解析;scopeOf 不讓別檔同名物件補上)。
 */
function flattenConstant(name, expression, out) {
  const raw = expression.trim().replace(/\s+as\s+const$/, "");
  if (!raw.startsWith("{") || matchingClose(raw, 0) !== raw.length - 1) {
    out.push([name, raw]);
    return;
  }
  for (const part of splitTopLevel(raw.slice(1, -1))) {
    const property = OBJECT_PROPERTY.exec(part);
    if (property) {
      flattenConstant(
        `${name}.${property[1] ?? property[3]}`,
        property[4],
        out,
      );
    } else if (IDENTIFIER.test(part)) {
      out.push([`${name}.${part}`, part]);
    }
  }
}

/** 檔案裡 `const NAME = <運算式>` 的名稱與原文;常數物件攤平成成員路徑。 */
function constantExpressions(text) {
  const stripped = stripComments(text);
  const skeleton = skeletonOf(stripped);
  const out = [];
  for (const match of skeleton.matchAll(CONSTANT_DECLARATION)) {
    flattenConstant(
      match[1],
      readExpression(skeleton, stripped, match.index + match[0].length),
      out,
    );
  }
  return out;
}

/**
 * 反覆代換到不再變動:`pending` 是 [名稱, 運算式];`known` 是已知的外部常數(import、跨檔),
 * 同名時 `pending` 自己的宣告優先。回傳只含 `pending` 解出的部分。
 */
function resolveConstants(pending, known = new Map()) {
  const table = new Map();
  const lookup = { get: (name) => table.get(name) ?? known.get(name) };
  let isChanged = true;
  while (isChanged) {
    isChanged = false;
    for (const [name, expression] of pending) {
      if (table.has(name)) continue;
      const value = resolveKeyExpression(expression, lookup);
      if (value !== null) {
        table.set(name, value);
        isChanged = true;
      }
    }
  }
  return table;
}

/** 常數表:反覆代換到不再變動(常數可由其他常數組成,跨檔)。 */
const constantTable = (texts) =>
  resolveConstants(texts.flatMap(constantExpressions));

const IMPORT_LIST =
  /\bimport\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"']+)\3/g;
/** 任何形式的 import 子句(default、`* as ns`、`{ … }`、type),只用來找本檔佔用的名稱。 */
const IMPORT_CLAUSE = /\bimport\s+([^'";]*?)\s+from\s*["']/g;
/** 本檔匯出的常數:`export const X`、`export { a, b as c }`(不帶 from)。 */
const EXPORTED_CONSTANT =
  /\bexport\s+(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
const LOCAL_EXPORT_LIST = /\bexport\s+(type\s+)?\{([^}]*)\}(?!\s*from\b)/g;

const rootOf = (name) => name.split(".")[0];

/** 本檔以 import(讀不讀得到都算)或本地宣告佔用的根名稱:這些名稱不可從跨檔常數表取值。 */
function ownedRoots(text) {
  const roots = new Set();
  for (const match of text.matchAll(IMPORT_CLAUSE)) {
    const clause = match[1].replace(/^type\s+/, "");
    const braces = /\{([^}]*)\}/.exec(clause);
    if (braces) {
      for (const [, local] of bindingsOf(
        braces[1].replaceAll(/\btype\s+/g, ""),
      )) {
        roots.add(local);
      }
    }
    for (const name of clause
      .replace(/\{[^}]*\}/, "")
      .split(/[\s,*]+/)
      .filter((part) => IDENTIFIER.test(part) && part !== "as")) {
      roots.add(name);
    }
  }
  for (const match of skeletonOf(text).matchAll(CONSTANT_DECLARATION)) {
    roots.add(match[1]);
  }
  return roots;
}
const REEXPORT_ALL = /\bexport\s+\*\s+from\s*(["'])([^"']+)\1/g;
const REEXPORT_LIST =
  /\bexport\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])([^"']+)\3/g;
const SOURCE_SUFFIXES = [
  "",
  ".ts",
  ".tsx",
  ".mts",
  ".js",
  ".mjs",
  "/index.ts",
  "/index.tsx",
  "/index.js",
];

/** `{ a, b as c, type T }` → [[原名, 本地名]](型別略過)。 */
function bindingsOf(list) {
  return list
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "" && !part.startsWith("type "))
    .map((part) => {
      const [imported, local = imported] = part
        .split(/\s+as\s+/)
        .map((name) => name.trim());
      return [imported, local];
    })
    .filter((names) => names.every((name) => IDENTIFIER.test(name)));
}

/**
 * 依 import 解析常數的讀檔器(一方的 tree):相對路徑照 TS 慣例補副檔名;`@repo/<套件>/<子路徑>`
 * 依 `packages/<目錄>/package.json` 的 name 找套件,子路徑對 `src/<子路徑>`(bunchee 由 exports 名反推來源的慣例)。
 * 讀不到、解析不了的 import 不提供常數(那些 key 照列為無法解析,不猜)。
 */
export function createModuleScope({ files, read }) {
  const fileSet = new Set(files);
  let packages = null;
  const packageDirs = () => {
    if (packages !== null) return packages;
    packages = new Map();
    for (const file of fileSet) {
      if (!/^packages\/[^/]+\/package\.json$/.test(file)) continue;
      try {
        const { name } = JSON.parse(read(file) ?? "");
        if (typeof name === "string")
          packages.set(name, path.posix.dirname(file));
      } catch {
        // 讀不懂的 package.json 不提供解析
      }
    }
    return packages;
  };
  const withSuffix = (base) =>
    SOURCE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(
      (file) => fileSet.has(file) && CODE_FILE.test(file),
    ) ??
    (base.endsWith(".js") && fileSet.has(`${base.slice(0, -3)}.ts`)
      ? `${base.slice(0, -3)}.ts`
      : null);
  const resolveSpecifier = (from, specifier) => {
    if (specifier.startsWith(".")) {
      return withSuffix(
        path.posix.normalize(
          path.posix.join(path.posix.dirname(from), specifier),
        ),
      );
    }
    const match = /^(@[^/]+\/[^/]+)(?:\/(.+))?$/.exec(specifier);
    const dir = match && packageDirs().get(match[1]);
    if (!dir) return null;
    return withSuffix(`${dir}/src/${match[2] ?? "index"}`);
  };
  /** 匯入名 → 本地名:`imported` 本身與 `imported.*` 成員都改掛到 `local`。 */
  const bind = (target, imported, local, values) => {
    for (const [name, value] of exportsOf(target)) {
      if (name === imported) values.set(local, value);
      else if (name.startsWith(`${imported}.`)) {
        values.set(`${local}${name.slice(imported.length)}`, value);
      }
    }
  };
  const importedOf = (file, text) => {
    const values = new Map();
    for (const match of text.matchAll(IMPORT_LIST)) {
      if (match[1]) continue;
      const target = resolveSpecifier(file, match[4]);
      if (target === null) continue;
      for (const [imported, local] of bindingsOf(match[2])) {
        bind(target, imported, local, values);
      }
    }
    return values;
  };
  const exportCache = new Map();
  /**
   * 檔案匯出的常數(攤平):`export const` 與 `export { a as b }` 的本地常數、`export { a as b } from` 轉出的,
   * 以及 `export * from` 轉出的。多個 `export *` 給同一個名稱不同值時視為歧義、不轉出(與 TypeScript 一致)。
   */
  function exportsOf(file) {
    if (exportCache.has(file)) return exportCache.get(file);
    exportCache.set(file, new Map()); // 循環 import:先給空表
    const text = stripComments(read(file) ?? "");
    const values = new Map();
    const ambiguous = new Set();
    for (const match of text.matchAll(REEXPORT_ALL)) {
      const target = resolveSpecifier(file, match[2]);
      if (target === null) continue;
      for (const [name, value] of exportsOf(target)) {
        if (values.has(name) && values.get(name) !== value) ambiguous.add(name);
        values.set(name, value);
      }
    }
    for (const name of ambiguous) values.delete(name);
    for (const match of text.matchAll(REEXPORT_LIST)) {
      if (match[1]) continue;
      const target = resolveSpecifier(file, match[4]);
      if (target === null) continue;
      for (const [imported, local] of bindingsOf(match[2])) {
        bind(target, imported, local, values);
      }
    }
    const imported = importedOf(file, text);
    const local = resolveConstants(
      constantExpressions(text),
      new Map([...imported, ...values]),
    );
    const visible = new Map([...imported, ...local]);
    const exported = new Map(
      [...text.matchAll(EXPORTED_CONSTANT)].map((match) => [
        match[1],
        match[1],
      ]),
    );
    for (const match of skeletonOf(text).matchAll(LOCAL_EXPORT_LIST)) {
      if (match[1]) continue;
      for (const [name, as] of bindingsOf(match[2])) {
        exported.set(as, name);
      }
    }
    for (const [as, name] of exported) {
      for (const [key, value] of visible) {
        if (key === name) values.set(as, value);
        else if (key.startsWith(`${name}.`)) {
          values.set(`${as}${key.slice(name.length)}`, value);
        }
      }
    }
    exportCache.set(file, values);
    return values;
  }
  /**
   * `file` 裡看得到的常數:`fallback`(跨檔常數表)< import 進來的 < 檔案自己宣告的。
   * 本檔以 import 或宣告佔用的根名稱(與其成員)不從 fallback 取:讀不到的 import、spread 缺的成員照列為無法解析,
   * 不讓別檔的同名物件補值。
   */
  const scopeOf = (file, fallback) => {
    const text = stripComments(read(file) ?? "");
    const owned = ownedRoots(text);
    const known = new Map([
      ...[...fallback].filter(([name]) => !owned.has(rootOf(name))),
      ...importedOf(file, text),
    ]);
    return new Map([
      ...known,
      ...resolveConstants(constantExpressions(text), known),
    ]);
  };
  return { scopeOf, resolveSpecifier };
}

/** key 所屬的 collection:往外找宣告陣列(nodes / permissions)、模組 helper 的呼叫或帶 `collection` 的 set。 */
function collectionOf(skeleton, text, objectOpen, constants) {
  let cursor = objectOpen;
  for (;;) {
    const parent = enclosingOpen(skeleton, cursor);
    if (parent === -1) return UNKNOWN_COLLECTION;
    const before = skeleton.slice(0, parent);
    if (skeleton[parent] === "[") {
      const property = /([A-Za-z_$][\w$]*)\s*:\s*$/.exec(before)?.[1];
      if (property && Object.hasOwn(ARRAY_COLLECTIONS, property)) {
        return ARRAY_COLLECTIONS[property];
      }
    } else if (skeleton[parent] === "(") {
      const callee = /([A-Za-z_$][\w$]*)\s*$/.exec(before)?.[1];
      if (callee && MODULE_HELPERS.has(callee)) return "modules";
    } else {
      const close = matchingClose(text, parent);
      const value =
        close === -1
          ? null
          : propertyValue(text.slice(parent, close + 1), "collection");
      if (value !== null) {
        return resolveKeyExpression(value, constants) ?? UNKNOWN_COLLECTION;
      }
    }
    cursor = parent;
  }
}

/**
 * seed 檔裡的 key 宣告 → `{ declared, unresolved, helperCalls }`:
 * declared / unresolved 是 `{ collection, key }` / `{ collection, expression }`;
 * helperCalls 是以模組 helper 宣告的模組(`{ helper, key }`),之後依 helper 本身的宣告展開推導出的 key。
 * `{ collection, key }` 形式的引用(關聯兩端、$seedRef)不是宣告;型別註記略過。
 */
export function seedKeys(text, constants) {
  const stripped = stripComments(text);
  const skeleton = skeletonOf(stripped);
  const declared = [];
  const unresolved = [];
  const helperCalls = [];
  for (const match of skeleton.matchAll(KEY_PROPERTY)) {
    const expression = readExpression(
      skeleton,
      stripped,
      match.index + match[0].length,
    );
    if (expression === "" || TYPE_KEYWORDS.has(expression)) continue;
    const objectOpen = enclosingOpen(skeleton, match.index);
    if (objectOpen === -1 || skeleton[objectOpen] !== "{") continue;
    const close = matchingClose(stripped, objectOpen);
    if (
      close !== -1 &&
      /\bcollection\s*:/.test(
        withoutStrings(topLevel(stripped.slice(objectOpen, close + 1))),
      )
    ) {
      continue;
    }
    const collection = collectionOf(skeleton, stripped, objectOpen, constants);
    const key = resolveKeyExpression(expression, constants);
    if (key === null && TYPE_NAME.test(expression)) continue;
    if (key === null) {
      unresolved.push({
        collection,
        expression: oneLine(expression),
        line: stripped.slice(0, match.index).split("\n").length,
      });
      continue;
    }
    declared.push({ collection, key });
    const parent = enclosingOpen(skeleton, objectOpen);
    const callee =
      parent !== -1 && skeleton[parent] === "("
        ? /([A-Za-z_$][\w$]*)\s*$/.exec(skeleton.slice(0, parent))?.[1]
        : undefined;
    if (callee && MODULE_HELPERS.has(callee)) {
      helperCalls.push({ helper: callee, key });
    }
  }
  return { declared, unresolved, helperCalls };
}

/**
 * 模組 helper 推導出的 key(例如表單模組的 `${key}.view-page`、`permissionKey(key, "view")`):
 * 取 helper 定義檔裡以參數 `key` 組成的宣告當樣板,代入呼叫時的模組 key。不另寫一份推導規則。
 */
function helperTemplates(entries) {
  const templates = new Map();
  for (const helper of MODULE_HELPERS) {
    const definition = entries.find(({ text }) =>
      text.includes(`function ${helper}(`),
    );
    if (definition) templates.set(helper, definition.unresolved);
  }
  return templates;
}

function expandHelperCalls(entry, templates, constants) {
  return entry.helperCalls.flatMap(({ helper, key }) => {
    const scoped = new Map([...constants, ["key", key]]);
    return (templates.get(helper) ?? []).flatMap(
      ({ collection, expression }) => {
        const derived = resolveKeyExpression(expression, scoped);
        return derived === null ? [] : [{ collection, key: derived }];
      },
    );
  });
}

/** helper 定義檔裡能以參數 `key` 代入的樣板不是無法解析的宣告。 */
function isHelperTemplate(expression, constants) {
  return (
    resolveKeyExpression(
      expression,
      new Map([...constants, ["key", "key"]]),
    ) !== null
  );
}

const isRevision = (file) => file.includes("/revisions/");
/** 測試檔(`*.test.*`)不是 seed 宣告:裡面的 key 是斷言用的,不會寫進資料庫。 */
const isTestFile = (file) => /\.test\.[cm]?[jt]sx?$/.test(file);

/**
 * 一方目前的 seed 宣告檔:非快照的檔,加上被這些檔 import 的 revisions 快照(設計器匯出、直接當 seed 用的那種)。
 * 只給 migration 明示套用的歷史快照不算目前宣告(已發布快照不能刪,退場是以新增版本表達)。
 */
function liveSeedFiles(blobs, prefix) {
  const files = [...blobs.keys()].filter(
    (file) =>
      file.startsWith(prefix) && CODE_FILE.test(file) && !isTestFile(file),
  );
  const currentText = files
    .filter((file) => !isRevision(file))
    .map((file) => blobs.get(file))
    .join("\n");
  return files.filter((file) => {
    if (!isRevision(file)) return true;
    const stem = path.posix.basename(file).replace(CODE_FILE, "");
    return currentText.includes(`revisions/${stem}`);
  });
}

const sameCollection = (a, b) =>
  a === b || a === UNKNOWN_COLLECTION || b === UNKNOWN_COLLECTION;

/**
 * 第 3 節:同 collection + key(任一方讀不出 collection 時只比 key)同時宣告在底座與專案的 seed(`items`)。
 * 專案 seed 裡無法靜態解析的 key 另列(`unresolved`,不算撞 key、不計入結果;正式組裝載入時的撞 key 檢查兜底),
 * 底座無法解析的只計數。`scopes.base` / `scopes.head` 是兩方 tree 的 createModuleScope,供依 import 解析常數。
 */
function seedKeyFindings(baseBlobs, headBlobs, scopes) {
  const baseFiles = liveSeedFiles(baseBlobs, BASE_SEEDS);
  const projectFiles = liveSeedFiles(headBlobs, PROJECT_SEEDS);
  // 常數另取 seed 執行器的定義(如 API_MODULE_KEY),宣告檔會 import 它們
  const runtimeTexts = [...baseBlobs.keys()]
    .filter(
      (file) =>
        file.startsWith(SEED_RUNTIME) &&
        CODE_FILE.test(file) &&
        !file.includes(".test."),
    )
    .map((file) => baseBlobs.get(file));
  const baseTexts = [
    ...baseFiles.map((file) => baseBlobs.get(file)),
    ...runtimeTexts,
  ];
  const baseConstants = constantTable(baseTexts);
  // 專案可 import 底座的常數:兩方的常數一起代換
  const projectConstants = constantTable([
    ...baseTexts,
    ...projectFiles.map((file) => headBlobs.get(file)),
  ]);
  const scan = (blobs, files, constants, scope) =>
    files.map((file) => ({
      file,
      text: blobs.get(file),
      ...seedKeys(blobs.get(file), scope.scopeOf(file, constants)),
    }));
  const base = scan(baseBlobs, baseFiles, baseConstants, scopes.base);
  const project = scan(headBlobs, projectFiles, projectConstants, scopes.head);
  // helper 由底座提供;專案呼叫的是同一份
  const templates = helperTemplates(base);
  for (const [entries, constants] of [
    [base, baseConstants],
    [project, projectConstants],
  ]) {
    for (const entry of entries) {
      entry.declared.push(...expandHelperCalls(entry, templates, constants));
    }
  }

  const duplicates = new Map();
  for (const { file, declared } of project) {
    for (const { collection, key } of declared) {
      const owners = base
        .filter((entry) =>
          entry.declared.some(
            (item) =>
              item.key === key && sameCollection(item.collection, collection),
          ),
        )
        .map((entry) => entry.file);
      if (owners.length === 0) continue;
      const id = `${key}\0${collection}`;
      const found = duplicates.get(id) ?? {
        kind: "duplicate",
        collection,
        key,
        base: owners,
        project: [],
      };
      if (!found.project.includes(file)) found.project.push(file);
      duplicates.set(id, found);
    }
  }
  const unresolved = project.flatMap(({ file, unresolved: expressions }) =>
    expressions.map(({ expression, line }) => ({
      kind: "unresolved",
      expression,
      line,
      path: file,
    })),
  );
  const byOrder = (order) => (a, b) =>
    order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0;
  return {
    items: [...duplicates.values()].sort(
      byOrder((item) => `${item.key}\0${item.collection}`),
    ),
    unresolved: unresolved.sort(
      byOrder((item) => `${item.path}\0${String(item.line).padStart(6, "0")}`),
    ),
    baseUnresolved: base.reduce(
      (sum, entry) =>
        sum +
        entry.unresolved.filter(
          ({ expression }) =>
            !(
              [...templates.values()].includes(entry.unresolved) &&
              isHelperTemplate(expression, baseConstants)
            ),
        ).length,
      0,
    ),
  };
}

// ---------------------------------------------------------------- 第 4 節

const EXPORT_DECLARATION =
  /\bexport\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\s*\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
const EXPORT_LIST = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g;

/**
 * 檔案的具名匯出。default 匯出一律不列(`export default function Page`、`export { x as default }`):
 * 頁面元件多半以 default 匯出,名稱與底座撞名不代表重複,列了只會誤報。
 * `export { default as X }` 是具名匯出 X,照列。
 * `isTest` 時字串內容先挖空:測試裡當夾具的程式碼字串(`"export function x() {}"`)不是匯出。
 * 一般檔不挖空:字串掃描不認 regex 字面值與 JSX 文字,`/'/`、`Don't` 會把後面的匯出一起挖掉。
 */
export function exportNames(text, { isTest = false } = {}) {
  const withoutComments = stripComments(text);
  const stripped = isTest ? skeletonOf(withoutComments) : withoutComments;
  const names = new Set();
  for (const match of stripped.matchAll(EXPORT_DECLARATION)) {
    names.add(match[1]);
  }
  for (const match of stripped.matchAll(EXPORT_LIST)) {
    for (const part of match[1].split(",")) {
      const name = part
        .trim()
        .replace(/^type\s+/, "")
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name && name !== "default" && /^[A-Za-z_$][\w$]*$/.test(name)) {
        names.add(name);
      }
    }
  }
  return names;
}

const stemOf = (file) => path.posix.basename(file).replace(CODE_FILE, "");

/**
 * 成對固定來源:STRUCT-12 列的專案來源,加上底座 tag 本身就在 project/ 路徑帶的檔(底座給空版、專案填內容,
 * 例:`project/database/tenant-purge.ts`),以及這些檔的測試(`x.test.ts` 對 `x.ts`)。
 * 升格後沒刪的專案檔不在底座 tag 的 project/ 路徑上(底座只會放到 base/ 或共用路徑),仍照比。
 */
const pairedSourcesOf = (baseFiles) =>
  new Set([
    ...PAIRED_PROJECT_SOURCES,
    ...baseFiles.filter(
      (file) => /(?:^|\/)project\//.test(file) && CODE_FILE.test(file),
    ),
  ]);

const isPairedSource = (file, paired) =>
  paired.has(file) ||
  (isTestFile(file) &&
    [...paired].some(
      (source) =>
        source.replace(CODE_FILE, "") === file.replace(/\.test\.[^.]+$/, ""),
    ));

const isProjectCode = (file, paired) =>
  classifyPath(file, "A") === "project" &&
  /(?:^|\/)project\//.test(file) &&
  CODE_FILE.test(file) &&
  !isPairedSource(file, paired) &&
  !NOT_CODE_DUPLICATES.some((pattern) => pattern.test(file));

/** 專案檔在底座的對應路徑:去掉 `project/` 一段,或換成 `base/`。 */
const mirrorPaths = (file) => [
  file.replace(/(^|\/)project\//, "$1"),
  file.replace(/(^|\/)project\//, "$1base/"),
];

/** 慣例檔名只在底座同名檔位於對應路徑時才算同名(見 CONVENTIONAL_STEMS)。 */
function sameNameFiles(file, candidates) {
  if (!CONVENTIONAL_STEMS.has(stemOf(file))) return candidates;
  const mirrors = mirrorPaths(file).map((mirror) =>
    mirror.replace(CODE_FILE, ""),
  );
  return candidates.filter((base) =>
    mirrors.includes(base.replace(CODE_FILE, "")),
  );
}

/** 各模組 `*-error.ts` 的 `…Error` helper 與底座各模組 `*-error.ts` 同名:每個模組本來就各有一份。 */
const isErrorHelperPair = (file, name, baseFiles) =>
  ERROR_MODULE.test(stemOf(file)) &&
  ERROR_HELPER.test(name) &&
  baseFiles.every((base) => ERROR_MODULE.test(stemOf(base)));

/** 模組慣例常數:底座匯出的都不在共用套件(各模組各一份)。 */
const isConventionalExport = (name, baseFiles) =>
  CONVENTIONAL_EXPORTS.has(name) &&
  baseFiles.every((base) => !SHARED_PACKAGE.test(base));

/** 測試輔助檔的匯出與底座測試輔助同名(`P`、`PASSWORD`、`FULL_PERMISSIONS`):各測試各備一份夾具。 */
const isTestHelperPair = (file, baseFiles) =>
  TEST_HELPER_FILE.test(file) && baseFiles.every(isBaseTestHelper);

function nameDuplicates(projectFiles, headBlobs, baseFiles, baseBlobs) {
  const byStem = new Map();
  const byExport = new Map();
  for (const file of baseFiles) {
    const stem = stemOf(file);
    if (stem !== "index") byStem.set(stem, [...(byStem.get(stem) ?? []), file]);
    for (const name of exportNames(baseBlobs.get(file) ?? "", {
      isTest: isTestFile(file),
    })) {
      byExport.set(name, [...(byExport.get(name) ?? []), file]);
    }
  }
  const items = [];
  for (const file of projectFiles) {
    const sameName = sameNameFiles(file, byStem.get(stemOf(file)) ?? []);
    const sameExports = [
      ...exportNames(headBlobs.get(file) ?? "", { isTest: isTestFile(file) }),
    ]
      .filter(
        (name) =>
          byExport.has(name) &&
          !isErrorHelperPair(file, name, byExport.get(name)) &&
          !isConventionalExport(name, byExport.get(name)) &&
          !isTestHelperPair(file, byExport.get(name)),
      )
      .sort()
      .map((name) => ({ name, base: byExport.get(name) }));
    if (sameName.length > 0 || sameExports.length > 0) {
      items.push({ path: file, sameName, sameExports });
    }
  }
  return items;
}

// ---------------------------------------------------------------- 第 5 節

export const PROJECT_PUBLIC = "packages/project-config/src/project/public.ts";
export const FIGMA_PROJECT_CONFIG = "scripts/figma-audit/project/config.js";
const PROJECT_API = "apps/api/src/project/";

/** 詞表來源檔(專案端):公開設定、Figma 稽核設定、專案 seed 與專案 API 程式。 */
const isTermSource = (file) =>
  file === PROJECT_PUBLIC ||
  file === FIGMA_PROJECT_CONFIG ||
  (CODE_FILE.test(file) &&
    (file.startsWith(PROJECT_SEEDS) || file.startsWith(PROJECT_API)));

/** `pattern`(結尾是左大括號)之後的物件字面值原文;找不到回 null。 */
function objectAfter(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return null;
  const open = match.index + match[0].length - 1;
  const close = matchingClose(text, open);
  return close === -1 ? null : text.slice(open, close + 1);
}

const COLLECTION_NAME =
  /\bcollection\s*:\s*(["'`])([a-z][a-z0-9]*)[a-z0-9_]*\1/g;

/**
 * 專案字樣的詞表,全取自既有來源、不另維護(`{ term, source }`,term 不分大小寫比對):
 * - 一定列入:`projectPublic.slug` 與 `brand.name`
 * - 底座 tag 裡已出現的不列(那是底座自己的詞彙,例:Figma 稽核把「看板」當專案頁名,但看板頻道是底座機制):
 *   Figma 稽核設定的 `projectTerms`、專案 seed 宣告的模組 key 第一段、專案 API 程式裡 collection 名稱的第一段
 * `isBaseTerm(term)` 回答底座是否已有這個詞。
 */
export function projectTermsOf(blobs, isBaseTerm) {
  const terms = new Map();
  const add = (term, source, isFixed) => {
    const key = term.trim().toLowerCase();
    if (key.length < 2 || terms.has(key)) return;
    if (!isFixed && isBaseTerm(term.trim())) return;
    terms.set(key, { term: term.trim(), source });
  };
  const publicText = stripComments(blobs.get(PROJECT_PUBLIC) ?? "");
  const slug = /\bslug\s*:\s*(["'`])([^"'`]+)\1/.exec(publicText)?.[2];
  if (slug) add(slug, "projectPublic.slug", true);
  const brand = objectAfter(publicText, /\bbrand\s*:\s*\{/);
  const brandName = brand && literalValue(propertyValue(brand, "name") ?? "");
  if (brandName) add(brandName, "projectPublic.brand.name", true);

  const figma = stripComments(blobs.get(FIGMA_PROJECT_CONFIG) ?? "");
  for (const element of arrayElements(figma, /\bprojectTerms\s*:\s*\[/) ?? []) {
    const value = literalValue(element);
    if (value) add(value, "figma-audit projectTerms", false);
  }

  const seedFiles = [...blobs.keys()].filter(
    (file) => file.startsWith(PROJECT_SEEDS) && CODE_FILE.test(file),
  );
  const constants = constantTable(seedFiles.map((file) => blobs.get(file)));
  for (const file of seedFiles) {
    for (const { collection, key } of seedKeys(blobs.get(file), constants)
      .declared) {
      if (collection === "modules") {
        add(key.split(".")[0], "專案 seed 模組 key", false);
      }
    }
  }
  for (const [file, text] of blobs) {
    if (!file.startsWith(PROJECT_API) || !CODE_FILE.test(file)) continue;
    for (const match of stripComments(text).matchAll(COLLECTION_NAME)) {
      add(match[2], "專案 collection 前綴", false);
    }
  }
  return [...terms.values()];
}

/** 讀 `commit` 的詞表來源並組詞表;`baseRoot` / `baseCommit` 決定哪些詞底座已有。 */
export function projectTermsAt(root, commit, { baseRoot, baseCommit }) {
  const blobs = readBlobs(
    root,
    commit,
    listTree(root, commit).filter(isTermSource),
  );
  return projectTermsOf(
    blobs,
    (term) =>
      runGit(baseRoot, ["grep", "-q", "-I", "-i", "-F", "-e", term, baseCommit])
        .status === 0,
  );
}

/** `git diff -U0` 的輸出 → 新增行 `{ path, line, text }`(刪除檔與二進位檔沒有新增行)。 */
export function addedLines(diffText) {
  const lines = [];
  let file = null;
  let next = 0;
  for (const raw of diffText.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      file = null;
    } else if (raw.startsWith("+++ ")) {
      file = raw === "+++ /dev/null" ? null : raw.slice(6);
    } else if (raw.startsWith("@@")) {
      next = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    } else if (file !== null && raw.startsWith("+")) {
      lines.push({ path: file, line: next, text: raw.slice(1) });
      next += 1;
    }
  }
  return lines;
}

/** 新增行裡出現的專案字樣:一行一筆(`{ path, line, terms }`)。 */
export function termHits(lines, terms) {
  const hits = [];
  for (const { path: file, line, text } of lines) {
    const lower = text.toLowerCase();
    const found = terms
      .filter(({ term }) => lower.includes(term.toLowerCase()))
      .map(({ term }) => term);
    if (found.length > 0) hits.push({ path: file, line, terms: found });
  }
  return hits;
}

/** `from..to` 的完整 `git diff -U0`(路徑不跳脫,供 addedLines 解析)。 */
export const zeroContextDiff = (root, from, to) =>
  git(root, [
    "-c",
    "core.quotePath=false",
    "diff",
    "-U0",
    "--no-color",
    "--no-renames",
    "--no-ext-diff",
    from,
    to,
  ]);

/** 第 5 節掃的檔:common 與 mixed(值行檔另由第 6 節逐行核對;生成產物改由它的來源命中)。 */
const isScannedForTerms = (file) =>
  ["common", "mixed"].includes(classifyPath(file, "M")) &&
  !isValueLineFile(file) &&
  !GENERATED_PATHS.some((pattern) => pattern.test(file));

const PACKAGE_MANIFEST = /^(?:apps|packages)\/[^/]+\/package\.json$/;
const PROJECT_SUBPATH = /^(?:\.\/)?project\//;
const PROJECT_TARGET = /(?:^|\/)project\//;

/** JSON 原文裡 `[from, to]` 範圍內 `"key": <值>` 的位置:`{ key, start, end }`(end 是值的最後一個字元)。 */
function jsonMember(text, key, from, to) {
  const pattern = new RegExp(
    `${JSON.stringify(key).replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*:\\s*`,
    "g",
  );
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  if (!match || match.index > to) return null;
  const first = match.index + match[0].length;
  const end = QUOTES.has(text[first])
    ? skipString(text, first) - 1
    : matchingClose(text, first);
  return end === -1 ? null : { start: match.index, value: first, end };
}

/**
 * 依賴宣告裡的專案段落:`exports` 與 `typesVersions` 中子路徑在 `project/` 底下、且每個目標路徑都在 `project/`
 * 底下的項目(專案純邏輯 STRUCT-07 的出口)。回傳這些項目所佔的行號(1 起算);讀不懂就回空集合(照掃)。
 * 子路徑或任一目標不在 project/ 的項目、其他欄位(dependencies 等)照掃。
 */
export function projectExportLines(text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return new Set();
  }
  const targetsOf = (value) =>
    typeof value === "string"
      ? [value]
      : value !== null && typeof value === "object"
        ? Object.values(value).flatMap(targetsOf)
        : [];
  const isObject = (value) => value !== null && typeof value === "object";
  const lineOf = (index) => text.slice(0, index).split("\n").length;
  const lines = new Set();
  /** `map` 是子路徑 → 目標的物件,`range` 是它在原文的位置。 */
  const collect = (map, range) => {
    for (const [subpath, value] of Object.entries(map)) {
      const targets = targetsOf(value);
      if (
        !PROJECT_SUBPATH.test(subpath) ||
        targets.length === 0 ||
        !targets.every((target) => PROJECT_TARGET.test(target))
      ) {
        continue;
      }
      const member = jsonMember(text, subpath, range.value, range.end);
      if (member === null) continue;
      // 只略過整行都屬於這一項的行(prettier 排版一項一行);與別的項目同一行就照掃
      const lineStart = text.lastIndexOf("\n", member.start) + 1;
      const lineEnd = text.indexOf("\n", member.end);
      if (
        text.slice(lineStart, member.start).trim() !== "" ||
        !/^\s*,?\s*$/.test(
          text.slice(member.end + 1, lineEnd === -1 ? text.length : lineEnd),
        )
      ) {
        continue;
      }
      for (
        let line = lineOf(member.start);
        line <= lineOf(member.end);
        line += 1
      ) {
        lines.add(line);
      }
    }
  };
  if (isObject(manifest?.exports)) {
    const range = jsonMember(text, "exports", 0, text.length);
    if (range !== null) collect(manifest.exports, range);
  }
  if (isObject(manifest?.typesVersions)) {
    const outer = jsonMember(text, "typesVersions", 0, text.length);
    for (const [version, map] of Object.entries(manifest.typesVersions)) {
      if (outer === null || !isObject(map)) continue;
      const range = jsonMember(text, version, outer.value, outer.end);
      if (range !== null) collect(map, range);
    }
  }
  return lines;
}

/** 第 5 節的新增行去掉依賴宣告裡的專案出口段落(`manifests` 是 path → HEAD 內容)。 */
const withoutProjectExports = (lines, manifests) => {
  const skipped = new Map(
    [...manifests].map(([file, text]) => [file, projectExportLines(text)]),
  );
  return lines.filter(({ path: file, line }) => !skipped.get(file)?.has(line));
};

// ---------------------------------------------------------------- 第 6 節

const linesOf = (text) => text.replace(/\r\n/g, "\n").split("\n");

/** JSON 檔只容許列出的頂層欄位不同。 */
const jsonExcept = (keys) => (base, head) => {
  let baseJson;
  let headJson;
  try {
    baseJson = JSON.parse(base);
    headJson = JSON.parse(head);
  } catch {
    return "不是合法的 JSON";
  }
  for (const key of keys) {
    delete baseJson[key];
    delete headJson[key];
  }
  return JSON.stringify(baseJson) === JSON.stringify(headJson)
    ? null
    : `${keys.join("、")} 以外的欄位與底座不同`;
};

/** `.env.example`:key 與註解照底座,只有 `KEY=` 後面的值(含註解掉的範例行)可以不同。 */
const envValues = (base, head) => {
  const normalize = (line) =>
    line.replace(/^(#\s*)?([A-Z][A-Z0-9_]*)=.*$/, "$1$2=");
  const [baseLines, headLines] = [linesOf(base), linesOf(head)];
  if (baseLines.length !== headLines.length) {
    return "行數與底座不同(增刪了 key 或註解)";
  }
  const index = baseLines.findIndex(
    (line, i) => normalize(line) !== normalize(headLines[i]),
  );
  return index === -1 ? null : `第 ${String(index + 1)} 行不是值的差異`;
};

/** 只有第一行(專案名稱的標題)可以不同。 */
const titleLine = (base, head) =>
  linesOf(base).slice(1).join("\n") === linesOf(head).slice(1).join("\n")
    ? null
    : "標題行以外與底座不同";

/** README:專案門面(第一個與底座共同的 `## ` 標題之前)可以不同,之後照底座。 */
const readmeIntro = (base, head) => {
  const [baseLines, headLines] = [linesOf(base), linesOf(head)];
  const baseHeadings = new Set(baseLines.filter((l) => l.startsWith("## ")));
  const start = headLines.findIndex(
    (line) => line.startsWith("## ") && baseHeadings.has(line),
  );
  if (start === -1) return "找不到與底座共同的 ## 標題";
  const baseStart = baseLines.indexOf(headLines[start]);
  return baseLines.slice(baseStart).join("\n") ===
    headLines.slice(start).join("\n")
    ? null
    : `${headLines[start]} 起與底座不同(只有開頭的專案介紹可以不同)`;
};

const identical = (base, head) => (base === head ? null : "應與底座相同");

/**
 * 值行檔(V2):這些位置放專案值,其餘內容照底座。專案值另有正本的不在此列
 * (例:compose 的預設值由根 `.env.example` 提供,compose 檔本身應與底座相同)。
 */
const VALUE_LINE_RULES = [
  { pattern: /^package\.json$/, check: jsonExcept(["name", "wowgoBase"]) },
  { pattern: /(?:^|\/)\.env\.example$/, check: envValues },
  { pattern: /^(?:CLAUDE|AGENTS)\.md$/, check: titleLine },
  { pattern: /^README\.md$/, check: readmeIntro },
  { pattern: /(?:^|\/)docker-compose\.ya?ml$/, check: identical },
];

export const isValueLineFile = (file) =>
  VALUE_LINE_RULES.some(({ pattern }) => pattern.test(file));

function valueLineItems(differences, baseBlobs, headBlobs) {
  const items = [];
  for (const { path: file, status } of differences) {
    const rule = VALUE_LINE_RULES.find(({ pattern }) => pattern.test(file));
    if (!rule) continue;
    if (status === "D" || status === "A") {
      items.push({
        path: file,
        note: status === "D" ? "專案刪除了底座的檔" : "底座沒有這個檔",
      });
      continue;
    }
    const note = rule.check(
      baseBlobs.get(file) ?? "",
      headBlobs.get(file) ?? "",
    );
    if (note !== null) items.push({ path: file, note });
  }
  return items;
}

// ---------------------------------------------------------------- 第 7 節

/**
 * 專案 skill(V4):classify 判 project 的 skill 目錄名稱須以 `<slug>-` 開頭,且
 * `.claude/skills/` 與 `.agents/skills/` 成對。專案 `skills-lock.json` 登記的外部 skill 不在此限
 * (名稱由上游決定,只裝在 `.agents/`)。
 */
function skillItems(headFiles, headBlobs, slug) {
  let external = new Set();
  try {
    external = new Set(
      Object.keys(JSON.parse(headBlobs.get("skills-lock.json") ?? "{}").skills),
    );
  } catch {
    // 讀不懂就當沒有外部 skill:專案 skill 照規則檢查
  }
  const roots = new Map();
  for (const file of headFiles) {
    const skill = skillOf(file);
    if (!skill || classifyPath(file, "A") !== "project") continue;
    if (external.has(skill.name)) continue;
    roots.set(skill.name, (roots.get(skill.name) ?? new Set()).add(skill.root));
  }
  const items = [];
  for (const [name, found] of [...roots].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!slug) {
      items.push({ name, note: "讀不出 projectPublic.slug,無法核對名稱" });
    } else if (!name.startsWith(`${slug}-`)) {
      items.push({ name, note: `名稱須以 ${slug}- 開頭` });
    }
    for (const root of ["claude", "agents"]) {
      if (!found.has(root)) {
        items.push({ name, note: `缺 .${root}/skills/${name}/(兩邊成對)` });
      }
    }
  }
  return items;
}

// ---------------------------------------------------------------- 報告

const code = (text) =>
  text.includes("`") ? `\`\` ${text} \`\`` : `\`${text}\``;
const codeList = (files) => files.map(code).join("、");

/** `hasNotes`:本節另附不計入的項目時,沒有計入項目也不寫「無。」(免得看成沒有待辦)。 */
function section(title, items, render, { hasNotes = false } = {}) {
  return [
    `## ${title}(${String(items.length)})`,
    "",
    ...(items.length > 0 ? items.map(render) : hasNotes ? [] : ["無。"]),
    "",
  ];
}

/** 報告頁尾的限制(逐節的漏報 / 誤報範圍;正本同 docs/deployment.md 升級後檢查)。 */
const LIMITATIONS = [
  "限制:第 1 節不列專案與混合路徑(混合路徑以 inspect 的 mixed 清單逐段核對)。",
  "第 2 節只認 page-replacements、help project/replacements/ 與專案 forms 的 options / pageOverrides;讀不懂的寫法照列為無法解析。",
  "第 3 節是靜態掃描:只認字串、常數(含 import 進來的與常數物件的成員)、${常數} 樣板、permissionKey() 與 formModuleDeclaration() 推導的 key,其他寫法在專案端另列為無法解析(不算撞 key、不計入結果)、底座端只計數;測試檔不掃;推導出的 wildcard 與 data_scope_targets 不另比(由模組 key 涵蓋);未被 import 的 revisions 快照不算;讀不出 collection 時只比 key;讀不到的 import 與 spread 帶進來的成員不猜值;查不到值的 PascalCase 單一名稱當型別註記略過。",
  "第 4 節只比專案 project/ 路徑的程式檔(不含成對固定來源與底座在 project/ 路徑帶的檔)與底座 common 程式檔的檔名(不含 index)與具名匯出(不含 default);registration / keys / fixtures 只在對應路徑才算同名,*-error.ts 的 …Error helper、模組慣例常數(分頁大小、稽核動作、遮罩字樣;底座共用套件匯出的照列)與測試輔助檔對底座測試輔助的同名匯出互不算;內容相同但名稱不同的重複抓不到。",
  "第 5 節只比對新增行與詞表(slug、品牌名一定列入;Figma 稽核 projectTerms、專案模組 key、collection 前綴在底座已出現就不列),不分大小寫;生成產物與 package.json 裡 project/ 子路徑的出口不掃;詞表沒有的業務用語抓不到。",
  "第 6 節只核對列出的值行檔(根 package.json、.env.example、CLAUDE.md / AGENTS.md 標題、README 開頭、docker-compose);其他混合檔仍以 inspect 逐段核對。",
  "第 7 節只看判為 project 的 skill 目錄,專案 skills-lock.json 登記的外部 skill 不檢查。",
];

function renderReport(report) {
  const {
    project,
    base,
    adopted,
    sections,
    baseUnresolvedSeedKeys,
    unresolvedSeedKeys,
    terms,
    unknownFiles,
  } = report;
  const total = Object.values(sections).reduce(
    (sum, items) => sum + items.length,
    0,
  );
  return [
    `# base-sync verify:${project.repository} 對照底座 ${base.tag}`,
    "",
    `- 專案 commit:${code(project.commit)}(只看已提交的 HEAD)`,
    `- 底座:${base.repository} ${base.tag} → ${code(base.commit)}`,
    `- 採用記錄(package.json wowgoBase):${adopted.tag} → ${code(adopted.commit)}`,
    `- 結果:${
      total === 0
        ? "已去除重複(七節皆為 0)"
        : `尚有 ${String(total)} 項待判讀;逐項說明是真正的專案客製或要回收 / 刪除`
    }${
      unresolvedSeedKeys.length === 0
        ? ""
        : `;另有 ${String(unresolvedSeedKeys.length)} 個無法解析的 seed key 待判讀(不計入,見第 3 節)`
    }`,
    `- 未歸類路徑(unknown,全樹;與底座不同的另列第 1 節):${String(unknownFiles.length)}${
      unknownFiles.length === 0 ? "" : `:${codeList(unknownFiles)}`
    }`,
    `- 專案字樣詞表:${terms.length === 0 ? "無" : codeList(terms.map(({ term }) => term))}`,
    "",
    ...section(
      `1. 非專案、非混合路徑與底座 ${base.tag} 仍不同`,
      sections.baseDifferences,
      (item) => `- ${item.category} ${item.status} ${code(item.path)}`,
    ),
    ...section("2. 客製替換登記", sections.customizations, (item) => {
      const key = item.key === null ? "" : ` ${code(item.key)}`;
      const note = item.note === null ? "" : `:${item.note}`;
      return `- ${item.kind}${key}(${code(item.path)})${note}`;
    }),
    ...section(
      "3. 底座 seed 與專案 seed 同 collection + key",
      sections.seedKeys,
      (item) =>
        `- ${item.collection} ${code(item.key)}:底座 ${codeList(item.base)};專案 ${codeList(item.project)}`,
      { hasNotes: unresolvedSeedKeys.length > 0 },
    ).toSpliced(
      -1,
      0,
      ...(unresolvedSeedKeys.length > 0
        ? [
            "",
            `專案 seed 另有 ${String(unresolvedSeedKeys.length)} 個 key 無法靜態解析,不算撞 key、不計入結果(正式組裝載入時仍會拒絕撞 key);逐項判讀:`,
            "",
            ...unresolvedSeedKeys.map(
              (item) =>
                `  - 無法解析的 key ${code(item.expression)}(${code(item.path)} 第 ${String(item.line)} 行)`,
            ),
          ]
        : []),
      ...(baseUnresolvedSeedKeys > 0
        ? [
            "",
            `底座 seed 另有 ${String(baseUnresolvedSeedKeys)} 個 key 無法靜態解析,未列入比對(不計入結果)。`,
          ]
        : []),
    ),
    ...section(
      "4. 專案路徑與底座同名或同匯出名稱",
      sections.nameDuplicates,
      (item) => {
        const details = [
          ...(item.sameName.length > 0
            ? [`同名 ${codeList(item.sameName)}`]
            : []),
          ...item.sameExports.map(
            ({ name, base: files }) =>
              `同匯出 ${code(name)}(${codeList(files)})`,
          ),
        ];
        return `- ${code(item.path)}:${details.join(";")}`;
      },
    ),
    ...section(
      "5. 共用與混合路徑新增了專案字樣",
      sections.termHits,
      (item) =>
        `- ${code(item.path)} 第 ${String(item.line)} 行:${codeList(item.terms)}`,
    ),
    ...section(
      "6. 值行檔在值行以外與底座不同",
      sections.valueLines,
      (item) => `- ${code(item.path)}:${item.note}`,
    ),
    ...section(
      "7. 專案 skill 的命名與成對",
      sections.skills,
      (item) => `- ${code(item.name)}:${item.note}`,
    ),
    "Figma 稽核與 CI 不在本報告內,仍依 docs/deployment.md 由人執行。",
    "",
    LIMITATIONS.join(""),
    "",
  ].join("\n");
}

function writeOut(target, markdown) {
  const dir = path.dirname(path.resolve(target));
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    fail("--out 的目錄不存在");
  }
  if (existsSync(target) && statSync(target).isDirectory()) {
    fail("--out 不可是目錄");
  }
  try {
    writeFileSync(target, markdown);
  } catch {
    fail("無法寫入 --out");
  }
}

export function verify(options) {
  const { tag } = options;
  if (!isTagName(tag)) fail("--tag 格式不符");
  const root = requireRepositoryRoot(options.project, "--project");
  const head = git(root, ["rev-parse", "--verify", "HEAD^{commit}"]);
  const project = loadProject(root, { ref: head, requireUpstream: false });
  const tagObject = resolveRef(root, `${RELEASE_PREFIX}${tag}`);
  if (tagObject === null) {
    fail(
      `${project.label} 沒有 ${RELEASE_PREFIX}${tag};先以 upgrade 取得並核對這個底座版本`,
    );
  }
  const tagCommit = git(root, [
    "rev-parse",
    "--verify",
    `${tagObject}^{commit}`,
  ]);
  if (!isAncestor(root, tagCommit, head)) {
    fail(
      `${project.label} 的 HEAD 尚未包含底座 ${tag};先提交升級 merge 再執行 verify`,
    );
  }

  const headFiles = listTree(root, head);
  const baseFiles = listTree(root, tagCommit);
  const baseCode = baseFiles.filter(
    (file) => CODE_FILE.test(file) && classifyPath(file, "A") === "common",
  );
  const paired = pairedSourcesOf(baseFiles);
  const projectCode = headFiles.filter((file) => isProjectCode(file, paired));
  const headBlobs = readBlobs(root, head, [
    ...headFiles.filter(
      (file) =>
        file === PAGE_REPLACEMENTS ||
        file === PROJECT_MODULE_PAGES ||
        (file.startsWith(PROJECT_SEEDS) && CODE_FILE.test(file)),
    ),
    ...projectCode,
  ]);
  const baseBlobs = readBlobs(root, tagCommit, [
    ...new Set([
      ...baseFiles.filter(
        (file) => file.startsWith(BASE_SEEDS) && CODE_FILE.test(file),
      ),
      ...baseCode,
    ]),
  ]);

  const scopeFor = (commit, files, blobs) =>
    createModuleScope({
      files,
      read: (file) => {
        if (!blobs.has(file)) {
          const [text] = readBlobs(root, commit, [file]).values();
          blobs.set(file, text ?? null);
        }
        return blobs.get(file) ?? null;
      },
    });
  const seedFindings = seedKeyFindings(baseBlobs, headBlobs, {
    base: scopeFor(tagCommit, baseFiles, new Map(baseBlobs)),
    head: scopeFor(head, headFiles, new Map(headBlobs)),
  });
  const differences = diffFiles(root, tagCommit, head);
  const valueFiles = differences
    .filter(({ path: file }) => isValueLineFile(file))
    .map(({ path: file }) => file);
  const baseValueBlobs = readBlobs(root, tagCommit, valueFiles);
  const headValueBlobs = readBlobs(root, head, [
    ...valueFiles,
    ...headFiles.filter((file) => file === "skills-lock.json"),
  ]);
  const terms = projectTermsAt(root, head, {
    baseRoot: root,
    baseCommit: tagCommit,
  });
  const slug = terms.find(
    ({ source }) => source === "projectPublic.slug",
  )?.term;
  const report = {
    project: { repository: project.repository, root, commit: head },
    base: {
      repository: project.adopted.repository,
      tag,
      tagObject,
      commit: tagCommit,
    },
    adopted: project.adopted,
    baseUnresolvedSeedKeys: seedFindings.baseUnresolved,
    unresolvedSeedKeys: seedFindings.unresolved,
    terms,
    unknownFiles: headFiles.filter(
      (file) => classifyPath(file, "A") === "unknown",
    ),
    sections: {
      baseDifferences: baseDifferences(differences),
      customizations: customizationItems(headFiles, headBlobs),
      seedKeys: seedFindings.items,
      nameDuplicates: nameDuplicates(
        projectCode,
        headBlobs,
        baseCode,
        baseBlobs,
      ),
      termHits: termHits(
        withoutProjectExports(
          addedLines(zeroContextDiff(root, tagCommit, head)).filter(
            ({ path: file }) => isScannedForTerms(file),
          ),
          readBlobs(
            root,
            head,
            differences
              .map(({ path: file }) => file)
              .filter((file) => PACKAGE_MANIFEST.test(file)),
          ),
        ),
        terms,
      ),
      valueLines: valueLineItems(differences, baseValueBlobs, headValueBlobs),
      skills: skillItems(headFiles, headValueBlobs, slug),
    },
  };
  const markdown = renderReport(report);
  if (options.out !== undefined) writeOut(options.out, markdown);
  const isClean = Object.values(report.sections).every(
    (items) => items.length === 0,
  );
  return { markdown, isClean };
}
