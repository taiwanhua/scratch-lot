import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "@jest/globals";
import { Schema } from "mongoose";
import {
  type Expression,
  type Node,
  ObjectFlags,
  type ObjectType,
  ScriptTarget,
  type SourceFile,
  type Type,
  type TypeChecker,
  TypeFlags,
  type TypeReference,
  createCompilerHost,
  createProgram,
  createSourceFile,
  forEachChild,
  isAsExpression,
  isElementAccessExpression,
  isNonNullExpression,
  isParenthesizedExpression,
  isPropertyAccessExpression,
  isSatisfiesExpression,
  isSpreadAssignment,
  isStringLiteralLike,
  parseJsonConfigFileContent,
  readConfigFile,
  sys,
} from "typescript";

import { TENANT_PURGE } from "./database.module";

/**
 * DATA-02(`docs/standards/api/data-layer.md`):hydrated document 的子文件不可用物件展開複製 ——
 * `{ ...doc.sub }` 只拿到 `$__parent`、`_doc` 等 Mongoose 內部屬性,真正的欄位全丟。
 *
 * 1. 子文件欄位清單從資料層實際組裝的 schema 推得(`database.module.ts` 的 `TENANT_PURGE.models`:
 *    底座與專案登記的全部 model),由 Mongoose 判斷哪個 path 是子文件(單一巢狀 / 子文件陣列,
 *    遞迴到子文件內層);Mixed、巢狀純物件、基本型別陣列不算。
 * 2. 掃 api 正式程式碼的物件展開:展開對象是 `x.<子文件欄位>` 或 `x.<子文件欄位>[i]`
 *    (含 `?.`、`!`、`as`、括號,欄位可在多層之下),且取值鏈的起點型別是 Mongoose 的 `Document`
 *    (repository 回傳的 hydrated document)→ 紅。起點是 `.lean()` / `toObject()` 結果或其他純物件的不擋。
 *
 * 看不出來的寫法靠 review 守 DATA-02:展開「拿到子文件的變數」(`rows.map((row) => ({ ...row }))`)、
 * 起點型別被寫成 schema class 而非 document 型別的參數。陣列展開(`[...doc.lines]`)元素仍是子文件,不在禁止之列。
 */
const API_ROOT = path.resolve(__dirname, "../..");
const SRC_ROOT = path.resolve(__dirname, "..");
const TYPE_CHECK_TIMEOUT_MS = 180_000;

/** 目錄下的正式程式檔(不含測試檔與測試輔助)。 */
function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      return entry === "test-support" ? [] : sourceFiles(full);
    }
    return entry.endsWith(".ts") && !entry.endsWith(".test.ts") ? [full] : [];
  });
}

/** schema 裡的子文件欄位名稱(path 的最後一段;遞迴收子文件內層的子文件)。 */
function subdocumentFieldsOf(
  schema: Schema,
  found = new Set<string>(),
  seen = new Set<Schema>(),
): Set<string> {
  if (seen.has(schema)) {
    return found;
  }
  seen.add(schema);
  schema.eachPath((pathName, schemaType) => {
    const nested = schemaType as {
      $isSingleNested?: boolean;
      $isMongooseDocumentArray?: boolean;
      schema?: Schema;
    };
    if (
      (nested.$isSingleNested || nested.$isMongooseDocumentArray) &&
      nested.schema
    ) {
      found.add(pathName.split(".").at(-1) ?? pathName);
      subdocumentFieldsOf(nested.schema, found, seen);
    }
  });
  return found;
}

/** 資料層組裝的全部 model(底座 + 專案登記)的子文件欄位。 */
function registeredSubdocumentFields(): Set<string> {
  const fields = new Set<string>();
  for (const model of TENANT_PURGE.models) {
    subdocumentFieldsOf(model.schema, fields);
  }
  return fields;
}

/** 剝掉不影響取值的外殼:括號、`!`、`as`、`satisfies`。 */
function unwrap(node: Expression): Expression {
  let current = node;
  while (
    isParenthesizedExpression(current) ||
    isNonNullExpression(current) ||
    isAsExpression(current) ||
    isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** 屬性取值(`x.a`、`x?.a`、`x["a"]`)的欄位名稱;其他寫法 = undefined。 */
function accessedName(node: Expression): string | undefined {
  if (isPropertyAccessExpression(node)) {
    return node.name.text;
  }
  if (
    isElementAccessExpression(node) &&
    isStringLiteralLike(node.argumentExpression)
  ) {
    return node.argumentExpression.text;
  }
  return undefined;
}

interface SpreadCandidate {
  line: number;
  field: string;
  /** 取值鏈的起點(`record.declared.rows[0]` 的 `record`)。 */
  root: Expression;
}

/** 物件展開對象指到子文件欄位的位置(先只看名稱,型別另判)。 */
function spreadCandidatesIn(
  source: SourceFile,
  fields: ReadonlySet<string>,
): SpreadCandidate[] {
  const found: SpreadCandidate[] = [];
  const visit = (node: Node): void => {
    if (isSpreadAssignment(node)) {
      let target = unwrap(node.expression);
      // `x.subs[i]`:展開子文件陣列的一個元素
      if (
        isElementAccessExpression(target) &&
        !isStringLiteralLike(target.argumentExpression)
      ) {
        target = unwrap(target.expression);
      }
      const field = accessedName(target);
      if (field !== undefined && fields.has(field)) {
        let root = target;
        while (
          isPropertyAccessExpression(root) ||
          isElementAccessExpression(root)
        ) {
          root = unwrap(root.expression);
        }
        found.push({
          line:
            source.getLineAndCharacterOfPosition(node.getStart(source)).line +
            1,
          field,
          root,
        });
      }
    }
    forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const MONGOOSE_PATH_PATTERN = /[/\\]mongoose[/\\]/;

function isTypeReference(type: Type): type is TypeReference {
  return (
    (type.flags & TypeFlags.Object) !== 0 &&
    ((type as ObjectType).objectFlags & ObjectFlags.Reference) !== 0
  );
}

/** 型別(含 union / intersection / 型別參數上界 / 繼承)是否為 Mongoose 的 `Document`(hydrated)。 */
function isMongooseDocumentType(
  type: Type | undefined,
  checker: TypeChecker,
  seen = new Set<Type>(),
): boolean {
  if (!type || seen.has(type)) {
    return false;
  }
  seen.add(type);
  const symbol = type.getSymbol();
  if (
    symbol?.getName() === "Document" &&
    (symbol.getDeclarations() ?? []).some((declaration) =>
      MONGOOSE_PATH_PATTERN.test(declaration.getSourceFile().fileName),
    )
  ) {
    return true;
  }
  // 泛型 class 的實例(`Subdocument<…>`)是 reference,往上找要看它的宣告
  const declared = isTypeReference(type) ? type.target : type;
  const related: (Type | undefined)[] = [
    ...(type.isUnionOrIntersection() ? type.types : []),
    type.isTypeParameter() ? checker.getBaseConstraintOfType(type) : undefined,
    ...(declared.isClassOrInterface() ? checker.getBaseTypes(declared) : []),
  ];
  return related.some((member) =>
    isMongooseDocumentType(member, checker, seen),
  );
}

interface SubdocumentSpread {
  file: string;
  line: number;
  field: string;
}

/**
 * 對一批檔案找出違反 DATA-02 的物件展開。`overrides` 以檔名覆寫內容(測試餵範例碼用;
 * 檔名放在 api 目錄內,import 照實際位置解析)。
 */
function findSubdocumentSpreads(
  files: readonly string[],
  fields: ReadonlySet<string>,
  overrides: ReadonlyMap<string, string> = new Map(),
): SubdocumentSpread[] {
  const contentOf = (file: string): string =>
    overrides.get(file) ?? readFileSync(file, "utf8");
  // 先只靠語法挑出有嫌疑的檔,沒有就不必起型別檢查
  const suspects = files.filter(
    (file) =>
      spreadCandidatesIn(
        createSourceFile(file, contentOf(file), ScriptTarget.Latest, true),
        fields,
      ).length > 0,
  );
  if (suspects.length === 0) {
    return [];
  }
  const config = readConfigFile(path.join(API_ROOT, "tsconfig.json"), (file) =>
    sys.readFile(file),
  );
  const { options } = parseJsonConfigFileContent(config.config, sys, API_ROOT);
  const compilerOptions = { ...options, noEmit: true, incremental: false };
  const host = createCompilerHost(compilerOptions, true);
  const baseFileExists = host.fileExists.bind(host);
  const baseReadFile = host.readFile.bind(host);
  host.fileExists = (file) => overrides.has(file) || baseFileExists(file);
  host.readFile = (file) => overrides.get(file) ?? baseReadFile(file);
  const program = createProgram(suspects, compilerOptions, host);
  const checker = program.getTypeChecker();
  return suspects.flatMap((file) => {
    const source = program.getSourceFile(file);
    if (!source) {
      throw new Error(`型別檢查讀不到檔案:${file}`);
    }
    return spreadCandidatesIn(source, fields)
      .filter(({ root }) =>
        isMongooseDocumentType(checker.getTypeAtLocation(root), checker),
      )
      .map(({ line, field }) => ({
        file: path.relative(SRC_ROOT, file).split(path.sep).join("/"),
        line,
        field,
      }));
  });
}

/** 範例碼假裝放在 `src/database/` 底下(檔案不存在,只活在記憶體)。 */
const SAMPLE_FILE = path.join(__dirname, "subdocument-spread.sample.ts");

const SAMPLE_PRELUDE = `
import type { HydratedDocument, Types } from "mongoose";

interface Row {
  amount: number;
}
interface Declared {
  total: number;
  rows: Row[];
}
interface Checkout {
  declared: Declared | null;
  lines: Row[];
  meta: Record<string, unknown>;
}
type CheckoutDocument = HydratedDocument<Checkout>;

declare const record: CheckoutDocument;
declare const plain: Checkout;
declare function load(): Promise<CheckoutDocument | null>;
declare const subdocument: Types.Subdocument & Declared;
`;

const SAMPLE_HEADER = "export async function sample(): Promise<unknown[]> {";

/** 範例函式本體裡被擋下的行號(本體第一行 = 1)。 */
function spreadsInSample(body: string, fields: ReadonlySet<string>): number[] {
  const head = `${SAMPLE_PRELUDE}\n${SAMPLE_HEADER}\n`;
  const offset = head.split("\n").length - 1;
  return findSubdocumentSpreads(
    [SAMPLE_FILE],
    fields,
    new Map([[SAMPLE_FILE, `${head}${body}\n}\n`]]),
  ).map(({ line }) => line - offset);
}

describe("DATA-02:hydrated 子文件不可用物件展開複製", () => {
  describe("子文件欄位從 schema 推得", () => {
    it("單一巢狀、子文件陣列與其內層算;Mixed、巢狀純物件、基本型別陣列不算", () => {
      const schema = new Schema({
        declared: {
          type: {
            _id: false,
            total: Number,
            rows: { type: [{ _id: false, amount: Number }], default: [] },
          },
          default: null,
        },
        lines: [{ _id: false, count: Number }],
        snapshot: new Schema({ name: String }),
        meta: { type: Schema.Types.Mixed, default: null },
        tags: { type: [String], default: [] },
        audience: { kind: String, ids: [String] },
      });
      expect(
        [...subdocumentFieldsOf(schema)].toSorted((left, right) =>
          left.localeCompare(right),
        ),
      ).toEqual(["declared", "lines", "rows", "snapshot"]);
    });

    it("資料層組裝的 model(底座 + 專案登記)有子文件欄位可比對", () => {
      expect(registeredSubdocumentFields().size).toBeGreaterThan(0);
    });
  });

  describe("展開的寫法(型別感知)", () => {
    const fields = new Set(["declared", "lines", "rows"]);

    it(
      "hydrated document 起點的子文件欄位 / 子文件陣列元素展開:擋下",
      () => {
        const lines = spreadsInSample(
          [
            "  const found = await load();",
            "  return [",
            "    { ...record.declared },",
            "    { ...record.declared?.rows[0] },",
            "    { ...(record.declared as Declared) },",
            '    { ...record["lines"][0] },',
            "    { ...found?.declared, extra: 1 },",
            "    { ...subdocument.rows[0] },",
            "  ];",
          ].join("\n"),
          fields,
        );
        expect(lines).toEqual([3, 4, 5, 6, 7, 8]);
      },
      TYPE_CHECK_TIMEOUT_MS,
    );

    it(
      "逐欄組、toObject()、純物件起點、非子文件欄位、陣列展開:不擋",
      () => {
        const lines = spreadsInSample(
          [
            "  return [",
            "    { total: record.declared?.total },",
            "    { ...record.toObject().declared },",
            "    { ...plain.declared },",
            "    { ...record.meta },",
            "    [...record.lines],",
            "    record.lines.map((line) => ({ amount: line.amount })),",
            "  ];",
          ].join("\n"),
          fields,
        );
        expect(lines).toEqual([]);
      },
      TYPE_CHECK_TIMEOUT_MS,
    );
  });

  it(
    "api 正式程式碼沒有展開 hydrated 子文件(底座與專案)",
    () => {
      const violations = findSubdocumentSpreads(
        sourceFiles(SRC_ROOT),
        registeredSubdocumentFields(),
      ).map(
        ({ file, line, field }) =>
          `${file}:${String(line)} 展開子文件「${field}」(DATA-02:改逐欄組、toObject() 或 .lean())`,
      );
      expect(violations).toEqual([]);
    },
    TYPE_CHECK_TIMEOUT_MS,
  );
});
