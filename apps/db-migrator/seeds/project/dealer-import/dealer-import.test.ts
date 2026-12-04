import { describe, expect, it } from "@jest/globals";

import {
  type GraphqlClient,
  GraphqlRequestError,
} from "../../../src/demo/graphql-client";
import { parseImportDealersArgs } from "./command";
import { parseDealerImportPlan } from "./plan";
import { runDealerImport } from "./run-import";

const DEALER = {
  licenseNo: "15100001",
  name: "測試甲",
  nationalId: "a000000001",
  licenseApprovedOn: "2026-12-04",
  licenseExpiresOn: "2036-12-04",
  birthday: "1995-03-26",
  phone: "039000000",
  mobile: "0900000000",
  mailingAddress: "宜蘭縣測試路 1 號",
  farmAssociation: "農會-測試",
  note: "編號 01",
};

const PLAN = {
  farmAssociations: [{ name: "農會-測試" }, { name: "一銀-測試" }],
  classADealers: [
    DEALER,
    {
      ...DEALER,
      licenseNo: "15100002",
      nationalId: "A000000002",
      farmAssociation: "一銀-測試",
      birthday: null,
    },
  ],
};

function parseDuplicateNationalIds() {
  return parseDealerImportPlan({
    ...PLAN,
    classADealers: [DEALER, { ...DEALER, licenseNo: "15100002" }],
  });
}

describe("匯入資料檔", () => {
  it("正規化:身分證字號轉大寫、缺席的選填欄位是 null", () => {
    const plan = parseDealerImportPlan({
      classADealers: [
        {
          licenseNo: "15100001",
          name: "測試甲",
          nationalId: "a000000001",
          licenseApprovedOn: "2026-12-04",
          licenseExpiresOn: "2036-12-04",
        },
      ],
    });
    expect(plan).toEqual({
      farmAssociations: [],
      classADealers: [
        {
          licenseNo: "15100001",
          name: "測試甲",
          nationalId: "A000000001",
          licenseApprovedOn: "2026-12-04",
          licenseExpiresOn: "2036-12-04",
          birthday: null,
          phone: null,
          mobile: null,
          mailingAddress: null,
          farmAssociation: null,
          note: null,
        },
      ],
    });
  });

  it.each([
    ["證號不是 8 碼", { licenseNo: "1510000101" }, /licenseNo 必須是 8 碼數字/],
    [
      "身分證字號格式",
      { nationalId: "A12345678" },
      /nationalId 必須是 1 個英文字母 \+ 9 碼數字/,
    ],
    ["日期格式", { licenseExpiresOn: "125.12.04" }, /必須是 YYYY-MM-DD/],
    ["手機有符號", { mobile: "0906-000-000" }, /mobile 只能是數字/],
    ["姓名超過 10 字", { name: "一二三四五六七八九十一" }, /name 超過 10 字/],
    [
      "農會不在清單內",
      { farmAssociation: "農會-別處" },
      /「農會-別處」不在 farmAssociations 內/,
    ],
  ])("擋下:%s", (_label, patch, message) => {
    expect(() =>
      parseDealerImportPlan({
        ...PLAN,
        classADealers: [{ ...DEALER, ...patch }],
      }),
    ).toThrow(message);
  });

  it("身分證字號重複:只報位置,不印出值", () => {
    expect(parseDuplicateNationalIds).toThrow(
      /nationalId 第 0 筆與第 1 筆重複/,
    );
    expect(parseDuplicateNationalIds).not.toThrow(/A000000001/);
  });

  it("指令參數:--apply 選填、未知參數拒絕", () => {
    const base = [
      "--api-url=https://api.example.test",
      "--tenant=demo",
      "--account=hq",
      "--file=plan.json",
    ];
    expect(parseImportDealersArgs(base).apply).toBe(false);
    expect(parseImportDealersArgs([...base, "--apply"]).apply).toBe(true);
    expect(() => parseImportDealersArgs([...base, "--password=x"])).toThrow(
      /無法辨識的參數/,
    );
  });
});

interface FakeDealer {
  id: string;
  type: "A" | "B";
  licenseNo: string;
  nationalId: string | null;
  input?: Record<string, unknown>;
}

interface FakeFarm {
  id: string;
  name: string;
  status: string;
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

/** 依 operation 名稱回應的假 api(只認本指令與開通「租戶」一步用到的幾支)。 */
function fakeApi(options: {
  slug?: string;
  dealers?: FakeDealer[];
  farms?: FakeFarm[];
  rejectLicenseNo?: string;
}) {
  const dealers = [...(options.dealers ?? [])];
  const farms = [...(options.farms ?? [])];
  const mutations: string[] = [];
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
          me: { currentOrg: { tenantId: "t1", tenantName: "測試租戶" } },
        });
      }
      if (query.includes("OnboardingTenantSlug")) {
        return respond({ org: { slug: options.slug ?? "demo" } });
      }
      if (query.includes("OnboardingTimezone")) {
        return respond({ me: { currentOrg: { timezone: "Asia/Taipei" } } });
      }
      if (query.includes("DealerImportDealers")) {
        return respond({
          lotteryDealers: page(
            dealers.filter((dealer) => dealer.type === input.type),
            input,
          ),
        });
      }
      if (query.includes("DealerImportFarmAssociations")) {
        return respond({ lotteryFarmAssociations: page(farms, input) });
      }
      if (query.includes("DealerImportCreateFarmAssociation")) {
        mutations.push(`farm:${String(input.name)}`);
        const farm = {
          id: `f${String(farms.length + 1)}`,
          name: String(input.name),
          status: "ACTIVE",
        };
        farms.push(farm);
        return respond({
          createLotteryFarmAssociation: { item: { id: farm.id } },
        });
      }
      if (query.includes("DealerImportCreateClassADealer")) {
        mutations.push(`dealer:${String(input.licenseNo)}`);
        if (input.licenseNo === options.rejectLicenseNo) {
          return Promise.reject(
            new GraphqlRequestError("invalid", "VALIDATION_FAILED", ["note"]),
          );
        }
        const dealer = {
          id: `d${String(dealers.length + 1)}`,
          type: "A" as const,
          licenseNo: String(input.licenseNo),
          nationalId: String(input.nationalId),
          input,
        };
        dealers.push(dealer);
        return respond({ createLotteryDealer: { item: { id: dealer.id } } });
      }
      return Promise.reject(new Error(`測試沒有準備這個 query:${query}`));
    },
  };
  return { client, dealers, farms, mutations };
}

async function run(
  api: ReturnType<typeof fakeApi>,
  apply: boolean,
  plan: unknown = PLAN,
) {
  const lines: string[] = [];
  const summary = await runDealerImport({
    client: api.client,
    plan: parseDealerImportPlan(plan),
    tenantSlug: "demo",
    apply,
    print: (line) => lines.push(line),
  });
  return { summary, lines };
}

describe("匯入流程(假 api)", () => {
  it("試跑:只讀,列出會建立的,不呼叫任何 mutation", async () => {
    const api = fakeApi({});
    const { summary, lines } = await run(api, false);
    expect(api.mutations).toEqual([]);
    expect(summary).toMatchObject({ farmsCreated: 2, dealersCreated: 2 });
    expect(lines.at(-1)).toMatch(/加 --apply 再跑一次/);
    expect(lines).toEqual(
      expect.arrayContaining([
        "  會建立:15100001 測試甲,農會「農會-測試」",
        "    身分證字號:A000000001",
        "    證照核准日:2026-12-04;證照到期日:2036-12-04",
        "    生日:1995-03-26;電話:039000000;手機:0900000000",
        "    通訊地址:宜蘭縣測試路 1 號",
        "    農會:農會-測試",
        "    備註:編號 01",
        "    生日:(空);電話:039000000;手機:0900000000",
      ]),
    );
  });

  it("寫入:先建農會再建甲類並綁定;日期以租戶時區 00:00 送", async () => {
    const api = fakeApi({});
    const { summary } = await run(api, true);
    expect(api.mutations).toEqual([
      "farm:農會-測試",
      "farm:一銀-測試",
      "dealer:15100001",
      "dealer:15100002",
    ]);
    expect(summary.failures).toEqual([]);
    expect(api.dealers[0]?.input).toMatchObject({
      type: "A",
      nationalId: "A000000001",
      farmAssociationId: "f1",
      licenseApprovedAt: "2026-12-03T16:00:00.000Z",
      licenseExpiresAt: "2036-12-03T16:00:00.000Z",
      birthday: "1995-03-25T16:00:00.000Z",
    });
    expect(api.dealers[1]?.input).toMatchObject({
      farmAssociationId: "f2",
      birthday: null,
    });
  });

  it("重跑:已存在的農會沿用、證號已存在的甲類跳過,不重複建立", async () => {
    const api = fakeApi({});
    await run(api, true);
    api.mutations.length = 0;
    const { summary } = await run(api, true);
    expect(api.mutations).toEqual([]);
    expect(summary).toMatchObject({
      farmsReused: 2,
      dealersSkipped: 2,
      dealersCreated: 0,
    });
  });

  it("身分證字號已被別的經銷商(含乙類)使用:記為失敗,不印身分證字號", async () => {
    const api = fakeApi({
      dealers: [
        {
          id: "b1",
          type: "B",
          licenseNo: "15999999",
          nationalId: "A000000001",
        },
      ],
    });
    const { summary, lines } = await run(api, true);
    expect(summary.failures).toEqual([
      { licenseNo: "15100001", reason: "身分證字號已被證號 15999999 使用" },
    ]);
    expect(api.mutations).not.toContain("dealer:15100001");
    expect(lines.join("\n")).not.toMatch(/A000000001/);
  });

  it("api 擋下某一筆:記下原因,繼續下一筆", async () => {
    const api = fakeApi({ rejectLicenseNo: "15100001" });
    const { summary } = await run(api, true);
    expect(summary.failures).toEqual([
      { licenseNo: "15100001", reason: "invalid(VALIDATION_FAILED,欄位:note)" },
    ]);
    expect(summary.dealersCreated).toBe(1);
  });

  it("登入者看不到身分證字號(沒有個資權限):停下,一筆都不寫", async () => {
    const api = fakeApi({
      dealers: [
        { id: "a1", type: "A", licenseNo: "15999999", nationalId: null },
      ],
    });
    await expect(run(api, true)).rejects.toThrow(/看得到經銷商個資/);
    expect(api.mutations).toEqual([]);
  });

  it("登入者所屬的租戶不是 --tenant:停下,一筆都不寫", async () => {
    const api = fakeApi({ slug: "other" });
    await expect(run(api, true)).rejects.toThrow(/不是要開通的 demo/);
    expect(api.mutations).toEqual([]);
  });

  it("沿用到停用中的農會:提示先改回啟用", async () => {
    const api = fakeApi({
      farms: [{ id: "f9", name: "農會-測試", status: "INACTIVE" }],
    });
    const { lines } = await run(api, false);
    expect(lines.join("\n")).toMatch(/沿用「農會-測試」\(停用中/);
  });
});
