import { describe, expect, it } from "@jest/globals";

import {
  type GraphqlClient,
  GraphqlRequestError,
} from "../../../src/demo/graphql-client";
import {
  type DealerShareMode,
  nextShareOrgs,
  runDealerShare,
} from "./run-share";
import { parseDealerShareArgs } from "./share-command";

const TENANT = "t1";
const OTHER = { orgId: "o2", includeDescendants: false };
const TARGET = { orgId: TENANT, includeDescendants: true };

interface FakeDealer {
  id: string;
  licenseNo: string;
  name: string;
  isShared: boolean;
  shareOrgs: { orgId: string; includeDescendants: boolean }[];
}

function page<T>(items: T[], input: { page: number; pageSize: number }) {
  return {
    items: items.slice(
      (input.page - 1) * input.pageSize,
      input.page * input.pageSize,
    ),
    totalCount: items.length,
  };
}

/** 依 operation 名稱回應的假 api。 */
function fakeApi(dealers: FakeDealer[], options: { rejectId?: string } = {}) {
  const updates: string[] = [];
  const client: GraphqlClient = {
    withToken: () => client,
    request: <TData>(
      query: string,
      variables: Record<string, unknown> = {},
    ) => {
      const input = variables.input as Record<string, unknown> & {
        page: number;
        pageSize: number;
      };
      const respond = (data: unknown) => Promise.resolve(data as TData);
      if (query.includes("OnboardingMe")) {
        return respond({
          me: { currentOrg: { tenantId: TENANT, tenantName: "測試租戶" } },
        });
      }
      if (query.includes("OnboardingTenantSlug")) {
        return respond({ org: { slug: "demo" } });
      }
      if (query.includes("DealerShareClassADealers")) {
        return respond({ lotteryDealers: page(dealers, input) });
      }
      if (query.includes("DealerShareUpdate")) {
        if (input.id === options.rejectId) {
          return Promise.reject(new GraphqlRequestError("no", "FORBIDDEN"));
        }
        const dealer = dealers.find((item) => item.id === input.id);
        if (dealer !== undefined) {
          dealer.shareOrgs = input.shareOrgs as FakeDealer["shareOrgs"];
        }
        updates.push(String(input.id));
        return respond({ updateLotteryDealer: { item: { id: input.id } } });
      }
      return Promise.reject(new Error(`測試沒有準備這個 query:${query}`));
    },
  };
  return { client, updates };
}

function dealer(id: string, shareOrgs: FakeDealer["shareOrgs"] = []) {
  return {
    id,
    licenseNo: `1510000${id}`,
    name: `甲${id}`,
    isShared: false,
    shareOrgs,
  };
}

async function run(
  api: ReturnType<typeof fakeApi>,
  mode: DealerShareMode,
  apply: boolean,
) {
  const lines: string[] = [];
  const summary = await runDealerShare({
    client: api.client,
    mode,
    tenantSlug: "demo",
    apply,
    print: (line) => lines.push(line),
  });
  return { summary, lines };
}

describe("共用給的計算", () => {
  it.each([
    ["share:空的 → 加上", "share", [], [TARGET]],
    ["share:保留其他對象", "share", [OTHER], [OTHER, TARGET]],
    ["share:已經有 → 不用改", "share", [TARGET], null],
    [
      "share:租戶不含下層 → 換成含下層",
      "share",
      [{ orgId: TENANT, includeDescendants: false }],
      [TARGET],
    ],
    ["unshare:只拿掉這一筆", "unshare", [OTHER, TARGET], [OTHER]],
    ["unshare:沒有 → 不用改", "unshare", [OTHER], null],
  ] as const)("%s", (_label, mode, current, expected) => {
    expect(nextShareOrgs(current, TENANT, mode)).toEqual(expected);
  });
});

describe("share-dealers / unshare-dealers(假 api)", () => {
  it("試跑:只讀,列出改前改後", async () => {
    const api = fakeApi([dealer("1"), dealer("2", [TARGET])]);
    const { summary, lines } = await run(api, "share", false);
    expect(api.updates).toEqual([]);
    expect(summary).toMatchObject({ changed: 1, unchanged: 1 });
    expect(lines).toContain("  會改:15100001 甲1(不共用 → 租戶與下層組織)");
  });

  it("share 再 unshare:回到原狀;共用進來的跳過", async () => {
    const dealers = [
      dealer("1"),
      dealer("2", [OTHER]),
      { ...dealer("3"), isShared: true },
    ];
    const api = fakeApi(dealers);
    const shared = await run(api, "share", true);
    expect(shared.summary).toMatchObject({ changed: 2, readOnly: 1 });
    expect(dealers.map((item) => item.shareOrgs)).toEqual([
      [TARGET],
      [OTHER, TARGET],
      [],
    ]);
    const again = await run(api, "share", true);
    expect(again.summary.changed).toBe(0);
    await run(api, "unshare", true);
    expect(dealers.map((item) => item.shareOrgs)).toEqual([[], [OTHER], []]);
  });

  it("api 擋下某一位:記下原因,繼續下一位", async () => {
    const api = fakeApi([dealer("1"), dealer("2")], { rejectId: "1" });
    const { summary } = await run(api, "share", true);
    expect(summary.failures).toEqual([
      { licenseNo: "15100001", reason: "no(FORBIDDEN)" },
    ]);
    expect(api.updates).toEqual(["2"]);
  });

  it("指令參數:不收 --file、--apply 選填", () => {
    const base = [
      "--api-url=https://api.example.test",
      "--tenant=demo",
      "--account=hq",
    ];
    expect(parseDealerShareArgs("share", base).apply).toBe(false);
    expect(parseDealerShareArgs("unshare", [...base, "--apply"]).apply).toBe(
      true,
    );
    expect(() =>
      parseDealerShareArgs("share", [...base, "--file=x.json"]),
    ).toThrow(/share-dealers --api-url/);
  });
});
