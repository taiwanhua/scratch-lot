/**
 * `import-dealers` 指令:把客戶給的甲類名單(先轉成 `plan.ts` 形狀的 JSON 檔)匯入一個租戶。
 * 操作者在**自己的終端機**執行(檔案含經銷商個資,只放自己的電腦):
 *
 * ```
 * pnpm --filter @repo/db-migrator import-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --file=<匯入資料 JSON 檔>          # 試跑(只讀)
 * pnpm --filter @repo/db-migrator import-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --file=<匯入資料 JSON 檔> --apply  # 寫入
 * ```
 *
 * - 帳號要能新增經銷商、看得到經銷商個資、新增農會(總部管理或租戶管理員)
 * - 密碼只在終端機輸入(不回顯),不從參數、環境變數或檔案讀;資料檔出現名稱含 password 的欄位就拒絕(沿用開通指令)
 * - `--tenant` 是要匯入的租戶短碼:登入者所屬的租戶不是它就停下,一筆都不寫
 *
 * 本檔沒有載入時的副作用(入口檔 `run.ts` 才有)。
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  type FetchLike,
  createGraphqlClient,
  graphqlEndpointOf,
  loginAs,
} from "../../../src/demo/graphql-client";
import {
  type SecretReader,
  createSecretReader,
} from "../../../src/demo/secret-input";
import { assertNoPasswordKeys } from "../onboarding/command";
import { type DealerImportPlan, parseDealerImportPlan } from "./plan";
import { type DealerImportSummary, runDealerImport } from "./run-import";

const USAGE =
  "用法:import-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --file=<匯入資料 JSON 檔> [--apply](密碼在終端機輸入)";

export const IMPORT_DEALERS_PASSWORD_LABEL = "登入密碼";

interface ImportDealersArgs {
  apiUrl: string;
  tenant: string;
  account: string;
  filePath: string;
  apply: boolean;
}

export interface ImportDealersCommandOptions {
  readSecret?: SecretReader;
  fetch?: FetchLike;
  print?: (line: string) => void;
}

export function parseImportDealersArgs(
  argv: readonly string[],
): ImportDealersArgs {
  const values = new Map<string, string>();
  let apply = false;
  for (const argument of argv) {
    if (argument === "--apply") {
      apply = true;
      continue;
    }
    const [flag = "", ...rest] = argument.split("=");
    if (!["--api-url", "--tenant", "--account", "--file"].includes(flag)) {
      throw new Error(`無法辨識的參數(${USAGE});密碼不從參數讀`);
    }
    values.set(flag, rest.join("="));
  }
  const required = (flag: string): string => {
    const value = values.get(flag)?.trim() ?? "";
    if (value === "") {
      throw new Error(`${flag} 必填(${USAGE})`);
    }
    return value;
  };
  const apiUrl = required("--api-url");
  graphqlEndpointOf(apiUrl);
  return {
    apiUrl,
    tenant: required("--tenant"),
    account: required("--account"),
    filePath: path.resolve(required("--file")),
    apply,
  };
}

export async function loadDealerImportPlan(
  filePath: string,
): Promise<DealerImportPlan> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    throw new Error(
      `讀不到匯入資料檔 ${filePath}:${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  assertNoPasswordKeys(raw);
  return parseDealerImportPlan(raw);
}

export async function runImportDealersCommand(
  argv: readonly string[],
  options: ImportDealersCommandOptions = {},
): Promise<DealerImportSummary> {
  const output =
    options.print ??
    ((line: string): void => {
      process.stdout.write(`${line}\n`);
    });
  const args = parseImportDealersArgs(argv);
  const plan = await loadDealerImportPlan(args.filePath);
  const password = await (options.readSecret ?? createSecretReader())(
    IMPORT_DEALERS_PASSWORD_LABEL,
  );
  const api = createGraphqlClient({
    apiUrl: args.apiUrl,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const client = await loginAs(
    api,
    { account: args.account, password },
    "匯入帳號",
  );
  return runDealerImport({
    client,
    plan,
    tenantSlug: args.tenant,
    apply: args.apply,
    print: output,
  });
}

export async function runImportDealersEntry(
  argv: readonly string[],
): Promise<void> {
  try {
    const summary = await runImportDealersCommand(argv);
    if (summary.failures.length > 0) {
      process.exitCode = 1;
    }
  } catch (error: unknown) {
    process.stderr.write(
      `import-dealers 失敗:${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
