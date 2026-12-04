/**
 * 甲類的「共用給:租戶與下層組織」批次設定與清除(`share-dealers` / `unshare-dealers` 指令;用法見 `share-command.ts`)。
 *
 * 寫法同 `run-import.ts`:以登入的 client 只走既有 GraphQL(`updateLotteryDealer` 只送 `id`、`shareOrgs`,
 * 其他欄位不動,api 照常檢查 `dealers.edit` 並寫操作紀錄);租戶短碼檢查沿用開通的「租戶」一步。
 *
 * - `share`:在每位甲類的「共用給」**加上**「租戶與下層組織」(`{ orgId: 租戶, includeDescendants: true }`),
 *   原本的其他共用對象保留;已經有就跳過。
 * - `unshare`:只**拿掉**這一筆,其他共用對象保留;沒有就跳過。兩者互為反向,可以來回重跑。
 * - 範圍 = 登入者看得到、且歸屬組織在可見範圍內的甲類(共用進來的只能看,跳過並列出)。
 * - 試跑(`apply: false`):只讀,列出每一位改前 / 改後。
 */
import {
  type GraphqlClient,
  GraphqlRequestError,
} from "../../../src/demo/graphql-client";
import { emptyState } from "../onboarding/context";
import { parseOnboardingPlan } from "../onboarding/plan";
import { tenantStep } from "../onboarding/steps/tenant";

const PAGE_SIZE = 100;
/** 一次並行幾支更新。 */
const CONCURRENCY = 10;

const CLASS_A_DEALERS = /* GraphQL */ `
  query DealerShareClassADealers($input: LotteryDealersInput!) {
    lotteryDealers(input: $input) {
      items {
        id
        licenseNo
        name
        isShared
        shareOrgs {
          orgId
          includeDescendants
        }
      }
      totalCount
    }
  }
`;

const UPDATE_SHARE_ORGS = /* GraphQL */ `
  mutation DealerShareUpdate($input: UpdateLotteryDealerInput!) {
    updateLotteryDealer(input: $input) {
      item {
        id
      }
    }
  }
`;

export type DealerShareMode = "share" | "unshare";

interface ShareOrg {
  orgId: string;
  includeDescendants: boolean;
}

interface ClassADealer {
  id: string;
  licenseNo: string;
  name: string;
  isShared: boolean;
  shareOrgs: ShareOrg[];
}

export interface RunDealerShareInput {
  client: GraphqlClient;
  mode: DealerShareMode;
  /** 租戶短碼(登入者所屬的租戶要是它,否則一筆都不寫)。 */
  tenantSlug: string;
  /** false = 試跑(只讀)。 */
  apply: boolean;
  print: (line: string) => void;
}

export interface DealerShareSummary {
  changed: number;
  unchanged: number;
  /** 共用進來的(只能看),不改。 */
  readOnly: number;
  failures: { licenseNo: string; reason: string }[];
}

function reasonOf(error: unknown): string {
  if (error instanceof GraphqlRequestError) {
    return `${error.message}(${error.code ?? "沒有錯誤碼"})`;
  }
  return error instanceof Error ? error.message : String(error);
}

async function loadClassADealers(
  client: GraphqlClient,
): Promise<ClassADealer[]> {
  const all: ClassADealer[] = [];
  for (let page = 1; ; page += 1) {
    const { lotteryDealers } = await client.request<{
      lotteryDealers: { items: ClassADealer[]; totalCount: number };
    }>(CLASS_A_DEALERS, {
      input: { type: "A", page, pageSize: PAGE_SIZE },
    });
    all.push(...lotteryDealers.items);
    if (
      lotteryDealers.items.length === 0 ||
      all.length >= lotteryDealers.totalCount
    ) {
      return all;
    }
  }
}

/** 改後的共用給;不用改就回 null。 */
export function nextShareOrgs(
  current: readonly ShareOrg[],
  tenantId: string,
  mode: DealerShareMode,
): ShareOrg[] | null {
  const isTarget = (entry: ShareOrg): boolean =>
    entry.orgId === tenantId && entry.includeDescendants;
  const has = current.some((entry) => isTarget(entry));
  if (mode === "share") {
    return has
      ? null
      : [
          ...current.filter((entry) => entry.orgId !== tenantId),
          { orgId: tenantId, includeDescendants: true },
        ];
  }
  return has ? current.filter((entry) => !isTarget(entry)) : null;
}

function describe(shareOrgs: readonly ShareOrg[], tenantId: string): string {
  if (shareOrgs.length === 0) {
    return "不共用";
  }
  return shareOrgs
    .map((entry) => {
      const name = entry.orgId === tenantId ? "租戶" : `組織 ${entry.orgId}`;
      return entry.includeDescendants ? `${name}與下層組織` : name;
    })
    .join("、");
}

interface ShareResult {
  /** null = 失敗(記在 `failure`)。 */
  kind: "changed" | "unchanged" | "readOnly" | null;
  line: string;
  failure?: { licenseNo: string; reason: string };
}

async function shareOne(
  client: GraphqlClient,
  dealer: ClassADealer,
  tenantId: string,
  mode: DealerShareMode,
  apply: boolean,
): Promise<ShareResult> {
  const label = `${dealer.licenseNo} ${dealer.name}`;
  if (dealer.isShared) {
    return { kind: "readOnly", line: `  共用進來的(只能看),跳過:${label}` };
  }
  const next = nextShareOrgs(dealer.shareOrgs, tenantId, mode);
  if (next === null) {
    return {
      kind: "unchanged",
      line: `  不用改:${label}(${describe(dealer.shareOrgs, tenantId)})`,
    };
  }
  const change = `${describe(dealer.shareOrgs, tenantId)} → ${describe(next, tenantId)}`;
  if (apply) {
    try {
      await client.request(UPDATE_SHARE_ORGS, {
        input: { id: dealer.id, shareOrgs: next },
      });
    } catch (error) {
      const reason = reasonOf(error);
      return {
        kind: null,
        line: `  ✗ ${label}:${reason}`,
        failure: { licenseNo: dealer.licenseNo, reason },
      };
    }
  }
  return {
    kind: "changed",
    line: `  ${apply ? "已改" : "會改"}:${label}(${change})`,
  };
}

export async function runDealerShare(
  input: RunDealerShareInput,
): Promise<DealerShareSummary> {
  const { client, mode, apply, print } = input;
  const state = emptyState();
  const [tenantLine = ""] = await tenantStep.run({
    client,
    plan: parseOnboardingPlan({}),
    activation: { mode: "EMAIL" },
    tenantSlug: input.tenantSlug,
    state,
  });
  const tenantId = state.tenant?.id ?? "";
  const action =
    mode === "share" ? "加上「租戶與下層組織」" : "拿掉「租戶與下層組織」";
  print(
    `${tenantLine}:甲類共用給${action}${apply ? "" : "(試跑:只讀,不寫入)"}`,
  );
  const summary: DealerShareSummary = {
    changed: 0,
    unchanged: 0,
    readOnly: 0,
    failures: [],
  };
  const dealers = await loadClassADealers(client);
  // api 沒有批次更新:每位一支 mutation,一次並行 CONCURRENCY 支(各自一個交易、改不同文件,互不衝突),輸出照原順序
  for (let start = 0; start < dealers.length; start += CONCURRENCY) {
    const chunk = dealers.slice(start, start + CONCURRENCY);
    const results = await Promise.all(
      chunk.map((dealer) => shareOne(client, dealer, tenantId, mode, apply)),
    );
    for (const result of results) {
      if (result.kind !== null) {
        summary[result.kind] += 1;
      }
      if (result.failure !== undefined) {
        summary.failures.push(result.failure);
      }
      print(result.line);
    }
  }
  const verb = apply ? "已改" : "會改";
  print(
    `完成${apply ? "" : "試跑"}:${verb} ${String(summary.changed)}、不用改 ${String(summary.unchanged)}、共用進來跳過 ${String(summary.readOnly)}、失敗 ${String(summary.failures.length)}`,
  );
  if (!apply) {
    print("試跑結束,沒有寫入任何資料。確認無誤後加 --apply 再跑一次。");
  }
  return summary;
}
