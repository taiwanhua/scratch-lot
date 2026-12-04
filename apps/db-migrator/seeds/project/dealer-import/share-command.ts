/**
 * `share-dealers` / `unshare-dealers` 指令:把租戶的全部甲類「共用給」加上 / 拿掉「租戶與下層組織」(`run-share.ts`)。
 * 操作者在**自己的終端機**執行:
 *
 * ```
 * pnpm --filter @repo/db-migrator share-dealers   --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號>          # 試跑(只讀)
 * pnpm --filter @repo/db-migrator share-dealers   --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --apply  # 寫入
 * pnpm --filter @repo/db-migrator unshare-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> [--apply] # 反向:拿掉
 * ```
 *
 * - 帳號要有 `dealers.edit`(總部管理或租戶管理員);密碼只在終端機輸入(不回顯)
 * - `--tenant` 是租戶短碼:登入者所屬的租戶不是它就停下,一筆都不寫
 *
 * 本檔沒有載入時的副作用(入口檔 `share-run.ts`、`unshare-run.ts` 才有)。
 */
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
import {
  type DealerShareMode,
  type DealerShareSummary,
  runDealerShare,
} from "./run-share";

const COMMAND_NAMES: Record<DealerShareMode, string> = {
  share: "share-dealers",
  unshare: "unshare-dealers",
};

export interface DealerShareArgs {
  apiUrl: string;
  tenant: string;
  account: string;
  apply: boolean;
}

export interface DealerShareCommandOptions {
  readSecret?: SecretReader;
  fetch?: FetchLike;
  print?: (line: string) => void;
}

export function parseDealerShareArgs(
  mode: DealerShareMode,
  argv: readonly string[],
): DealerShareArgs {
  const usage = `用法:${COMMAND_NAMES[mode]} --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> [--apply](密碼在終端機輸入)`;
  const values = new Map<string, string>();
  let apply = false;
  for (const argument of argv) {
    if (argument === "--apply") {
      apply = true;
      continue;
    }
    const [flag = "", ...rest] = argument.split("=");
    if (!["--api-url", "--tenant", "--account"].includes(flag)) {
      throw new Error(`無法辨識的參數(${usage});密碼不從參數讀`);
    }
    values.set(flag, rest.join("="));
  }
  const required = (flag: string): string => {
    const value = values.get(flag)?.trim() ?? "";
    if (value === "") {
      throw new Error(`${flag} 必填(${usage})`);
    }
    return value;
  };
  const apiUrl = required("--api-url");
  graphqlEndpointOf(apiUrl);
  return {
    apiUrl,
    tenant: required("--tenant"),
    account: required("--account"),
    apply,
  };
}

export async function runDealerShareCommand(
  mode: DealerShareMode,
  argv: readonly string[],
  options: DealerShareCommandOptions = {},
): Promise<DealerShareSummary> {
  const output =
    options.print ??
    ((line: string): void => {
      process.stdout.write(`${line}\n`);
    });
  const args = parseDealerShareArgs(mode, argv);
  const password = await (options.readSecret ?? createSecretReader())(
    "登入密碼",
  );
  const api = createGraphqlClient({
    apiUrl: args.apiUrl,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
  });
  const client = await loginAs(
    api,
    { account: args.account, password },
    "登入帳號",
  );
  return runDealerShare({
    client,
    mode,
    tenantSlug: args.tenant,
    apply: args.apply,
    print: output,
  });
}

export async function runDealerShareEntry(
  mode: DealerShareMode,
  argv: readonly string[],
): Promise<void> {
  try {
    const summary = await runDealerShareCommand(mode, argv);
    if (summary.failures.length > 0) {
      process.exitCode = 1;
    }
  } catch (error: unknown) {
    process.stderr.write(
      `${COMMAND_NAMES[mode]} 失敗:${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
