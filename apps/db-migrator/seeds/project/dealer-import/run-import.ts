/**
 * 甲類批次匯入本體(`import-dealers` 指令;用法見 `command.ts`)。
 *
 * 寫法同開通腳本(`../onboarding/run-onboarding.ts`):以登入的 client 只走既有 GraphQL
 * (`createLotteryFarmAssociation`、`createLotteryDealer`),格式、唯一性、權限、農會守門與操作紀錄都照 api;不連資料庫。
 * 租戶短碼檢查沿用開通的「租戶」一步,日期換算沿用 `tenant-dates.ts`。
 *
 * - **冪等**:農會以名稱找回(已存在就沿用,不改);甲類以證號找回(已存在就跳過,不改它的資料)。重跑只補缺的。
 * - **試跑**(`apply: false`):只讀,列出每一筆會怎麼處理,一筆都不寫。
 * - 某一筆被 api 擋下 → 記下原因、繼續下一筆,最後列出全部失敗的;補好資料檔後重跑即可。
 * - 試跑會列出每位要建立的甲類的全部欄位(含個資,供操作者逐筆核對);身分證衝突只說「已被證號 N 使用」,不印對方的身分證字號。
 */
import {
  type GraphqlClient,
  GraphqlRequestError,
} from "../../../src/demo/graphql-client";
import { emptyState } from "../onboarding/context";
import { parseOnboardingPlan } from "../onboarding/plan";
import { tenantStep } from "../onboarding/steps/tenant";
import { tenantDayInstants } from "../onboarding/tenant-dates";
import type { DealerImportClassADealer, DealerImportPlan } from "./plan";

const PAGE_SIZE = 100;

const DEALERS = /* GraphQL */ `
  query DealerImportDealers($input: LotteryDealersInput!) {
    lotteryDealers(input: $input) {
      items {
        id
        licenseNo
        nationalId
      }
      totalCount
    }
  }
`;

const FARM_ASSOCIATIONS = /* GraphQL */ `
  query DealerImportFarmAssociations($input: LotteryFarmAssociationsInput!) {
    lotteryFarmAssociations(input: $input) {
      items {
        id
        name
        status
      }
      totalCount
    }
  }
`;

const CREATE_FARM_ASSOCIATION = /* GraphQL */ `
  mutation DealerImportCreateFarmAssociation(
    $input: CreateLotteryFarmAssociationInput!
  ) {
    createLotteryFarmAssociation(input: $input) {
      item {
        id
      }
    }
  }
`;

const CREATE_DEALER = /* GraphQL */ `
  mutation DealerImportCreateClassADealer($input: CreateLotteryDealerInput!) {
    createLotteryDealer(input: $input) {
      item {
        id
      }
    }
  }
`;

interface ExistingDealer {
  id: string;
  licenseNo: string;
  nationalId: string | null;
}

interface ExistingFarm {
  id: string;
  name: string | null;
  status: string;
}

export interface RunDealerImportInput {
  client: GraphqlClient;
  plan: DealerImportPlan;
  /** 要匯入的租戶短碼(登入者所屬的租戶要是它,否則一筆都不寫)。 */
  tenantSlug: string;
  /** false = 試跑(只讀)。 */
  apply: boolean;
  print: (line: string) => void;
}

export interface DealerImportSummary {
  farmsCreated: number;
  farmsReused: number;
  dealersCreated: number;
  dealersSkipped: number;
  /** 失敗的甲類:證號與原因。 */
  failures: { licenseNo: string; reason: string }[];
}

async function readAllPages<T>(
  load: (page: number) => Promise<{ items: T[]; totalCount: number }>,
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page += 1) {
    const { items, totalCount } = await load(page);
    all.push(...items);
    if (items.length === 0 || all.length >= totalCount) {
      return all;
    }
  }
}

async function loadDealers(client: GraphqlClient): Promise<ExistingDealer[]> {
  const all: ExistingDealer[] = [];
  for (const type of ["A", "B"] as const) {
    all.push(
      ...(await readAllPages(async (page) => {
        const data = await client.request<{
          lotteryDealers: { items: ExistingDealer[]; totalCount: number };
        }>(DEALERS, { input: { type, page, pageSize: PAGE_SIZE } });
        return data.lotteryDealers;
      })),
    );
  }
  return all;
}

async function loadFarms(client: GraphqlClient): Promise<ExistingFarm[]> {
  return readAllPages(async (page) => {
    const data = await client.request<{
      lotteryFarmAssociations: { items: ExistingFarm[]; totalCount: number };
    }>(FARM_ASSOCIATIONS, { input: { page, pageSize: PAGE_SIZE } });
    return data.lotteryFarmAssociations;
  });
}

function reasonOf(error: unknown): string {
  if (error instanceof GraphqlRequestError) {
    const fields =
      error.fields.length > 0 ? `,欄位:${error.fields.join("、")}` : "";
    return `${error.message}(${error.code ?? "沒有錯誤碼"}${fields})`;
  }
  return error instanceof Error ? error.message : String(error);
}

function dealerInput(
  dealer: DealerImportClassADealer,
  instantOf: (text: string) => string,
  farmId: string | null,
) {
  return {
    type: "A",
    licenseNo: dealer.licenseNo,
    name: dealer.name,
    nationalId: dealer.nationalId,
    licenseApprovedAt: instantOf(dealer.licenseApprovedOn),
    licenseExpiresAt: instantOf(dealer.licenseExpiresOn),
    birthday: dealer.birthday === null ? null : instantOf(dealer.birthday),
    phone: dealer.phone,
    mobile: dealer.mobile,
    mailingAddress: dealer.mailingAddress,
    farmAssociationId: farmId,
    note: dealer.note,
  };
}

interface ImportContext {
  client: GraphqlClient;
  apply: boolean;
  print: (line: string) => void;
  summary: DealerImportSummary;
}

/** 農會:同名的沿用(取清單裡第一筆),沒有就建立;回傳名稱 → id(試跑時沒有新建的 id)。 */
async function importFarms(
  context: ImportContext,
  farms: DealerImportPlan["farmAssociations"],
): Promise<Map<string, string>> {
  const { client, apply, print, summary } = context;
  const existing = await loadFarms(client);
  const farmIds = new Map<string, string>();
  print(`農會 ${String(farms.length)} 個:`);
  for (const farm of farms) {
    const found = existing.find((item) => item.name === farm.name);
    if (found !== undefined) {
      farmIds.set(farm.name, found.id);
      summary.farmsReused += 1;
      const warning =
        found.status === "ACTIVE"
          ? ""
          : "(停用中:綁定會被擋下,請先在畫面改回啟用)";
      print(`  沿用「${farm.name}」${warning}`);
      continue;
    }
    if (apply) {
      const data = await client.request<{
        createLotteryFarmAssociation: { item: { id: string } };
      }>(CREATE_FARM_ASSOCIATION, {
        input: { name: farm.name, note: farm.note, status: "ACTIVE" },
      });
      farmIds.set(farm.name, data.createLotteryFarmAssociation.item.id);
    }
    summary.farmsCreated += 1;
    print(`  ${apply ? "建立" : "會建立"}「${farm.name}」`);
  }
  return farmIds;
}

/** 既有的甲乙類(證號、身分證字號都是租戶內所有經銷商之間唯一);看不到身分證字號就停下。 */
async function loadDealerIndex(
  client: GraphqlClient,
  needNationalIds: boolean,
): Promise<{
  byLicense: Map<string, ExistingDealer>;
  byNationalId: Map<string | null, ExistingDealer>;
}> {
  const existing = await loadDealers(client);
  if (
    needNationalIds &&
    existing.some((dealer) => dealer.nationalId === null)
  ) {
    throw new Error(
      "登入者看不到經銷商的身分證字號:要用有「看得到經銷商個資」權限的帳號(總部管理或租戶管理員)",
    );
  }
  return {
    byLicense: new Map(existing.map((dealer) => [dealer.licenseNo, dealer])),
    byNationalId: new Map(
      existing.map((dealer) => [dealer.nationalId, dealer]),
    ),
  };
}

function show(value: string | null): string {
  return value ?? "(空)";
}

/** 試跑時列出會寫入的每一欄(操作者自己的終端機,供逐筆核對;含個資)。 */
function previewLines(dealer: DealerImportClassADealer): string[] {
  return [
    `身分證字號:${dealer.nationalId}`,
    `證照核准日:${dealer.licenseApprovedOn};證照到期日:${dealer.licenseExpiresOn}`,
    `生日:${show(dealer.birthday)};電話:${show(dealer.phone)};手機:${show(dealer.mobile)}`,
    `通訊地址:${show(dealer.mailingAddress)}`,
    `農會:${show(dealer.farmAssociation)}`,
    `備註:${show(dealer.note)}`,
  ];
}

/** 一位甲類:證號已存在就跳過;身分證字號被別的證號用了就記為失敗(不印身分證字號)。 */
async function importDealer(
  context: ImportContext,
  dealer: DealerImportClassADealer,
  index: Awaited<ReturnType<typeof loadDealerIndex>>,
  create: (dealer: DealerImportClassADealer) => Promise<string>,
): Promise<void> {
  const { apply, print, summary } = context;
  const label = `${dealer.licenseNo} ${dealer.name}`;
  const fail = (reason: string): void => {
    summary.failures.push({ licenseNo: dealer.licenseNo, reason });
    print(`  ✗ ${label}:${reason}`);
  };
  if (index.byLicense.has(dealer.licenseNo)) {
    summary.dealersSkipped += 1;
    print(`  已存在(證號相同),跳過:${label}`);
    return;
  }
  const owner = index.byNationalId.get(dealer.nationalId);
  if (owner !== undefined) {
    fail(`身分證字號已被證號 ${owner.licenseNo} 使用`);
    return;
  }
  const farmText =
    dealer.farmAssociation === null ? "" : `,農會「${dealer.farmAssociation}」`;
  if (!apply) {
    summary.dealersCreated += 1;
    print(`  會建立:${label}${farmText}`);
    for (const line of previewLines(dealer)) {
      print(`    ${line}`);
    }
    return;
  }
  try {
    const created = {
      id: await create(dealer),
      licenseNo: dealer.licenseNo,
      nationalId: dealer.nationalId,
    };
    index.byLicense.set(created.licenseNo, created);
    index.byNationalId.set(created.nationalId, created);
    summary.dealersCreated += 1;
    print(`  建立:${label}${farmText}`);
  } catch (error) {
    fail(reasonOf(error));
  }
}

export async function runDealerImport(
  input: RunDealerImportInput,
): Promise<DealerImportSummary> {
  const { client, plan, apply, print } = input;
  const summary: DealerImportSummary = {
    farmsCreated: 0,
    farmsReused: 0,
    dealersCreated: 0,
    dealersSkipped: 0,
    failures: [],
  };
  const context: ImportContext = { client, apply, print, summary };
  // 1. 租戶:登入者所屬的租戶不是 --tenant 就停下(同開通腳本第一步)
  const [tenantLine = ""] = await tenantStep.run({
    client,
    plan: parseOnboardingPlan({}),
    activation: { mode: "EMAIL" },
    tenantSlug: input.tenantSlug,
    state: emptyState(),
  });
  print(`${tenantLine}${apply ? "" : "(試跑:只讀,不寫入)"}`);
  const instantOf = await tenantDayInstants(client);
  // 2. 先讀既有經銷商(權限不足在寫任何東西之前停下),再處理農會、甲類
  const index = await loadDealerIndex(client, plan.classADealers.length > 0);
  const farmIds = await importFarms(context, plan.farmAssociations);
  const create = async (dealer: DealerImportClassADealer): Promise<string> => {
    const farmId =
      dealer.farmAssociation === null
        ? null
        : (farmIds.get(dealer.farmAssociation) ?? null);
    const data = await client.request<{
      createLotteryDealer: { item: { id: string } };
    }>(CREATE_DEALER, { input: dealerInput(dealer, instantOf, farmId) });
    return data.createLotteryDealer.item.id;
  };
  print(`甲類 ${String(plan.classADealers.length)} 位:`);
  for (const dealer of plan.classADealers) {
    await importDealer(context, dealer, index, create);
  }

  const verb = apply ? "" : "會";
  print(
    `完成${apply ? "" : "試跑"}:農會${verb}建立 ${String(summary.farmsCreated)}、沿用 ${String(summary.farmsReused)};甲類${verb}建立 ${String(summary.dealersCreated)}、已存在跳過 ${String(summary.dealersSkipped)}、失敗 ${String(summary.failures.length)}`,
  );
  if (!apply) {
    print("試跑結束,沒有寫入任何資料。確認無誤後加 --apply 再跑一次。");
  }
  return summary;
}
