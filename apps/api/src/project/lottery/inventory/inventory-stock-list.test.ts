import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Connection, Types } from "mongoose";

import {
  INVENTORY_MODULE_KEYS,
  INVENTORY_PERMISSIONS as P,
  STORE_PERMISSIONS,
  TICKET_EVENT_TYPE,
  TICKET_LOCATION_KIND,
} from "@repo/domain/project/lottery";

import {
  type AuthTestApp,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg, createUser } from "../../../auth/test-support/fixtures";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import { login } from "../../../demo-items-two/test-support/fixtures";
import { createRole } from "../../../permission/test-support/fixtures";
import { insertDealer } from "../purchase/test-support/purchase-fixtures";
import { PASSWORD, errorOf, ok } from "../test-support/master-data-fixtures";

const BOOK_FIELDS = /* GraphQL */ `
  id
  bookNo
  gameCode
  state
  source
  purchasedAt
  purchaseDealer {
    id
    name
  }
  discontinuedState
  daysToDiscontinued
  holdings {
    org {
      name
    }
    count
    saleEligibility
    stockedDays
  }
`;

const BOOKS = /* GraphQL */ `
  query StockListBooks($input: LotteryInventoryBooksInput!) {
    lotteryInventoryBooks(input: $input) {
      items {
        ${BOOK_FIELDS}
      }
      totalCount
    }
  }
`;

const CREATE = /* GraphQL */ `
  mutation StockListCreateOpening($input: CreateLotteryOpeningBookInput!) {
    createLotteryOpeningBook(input: $input) {
      bookId
    }
  }
`;

const UPDATE_PURCHASE = /* GraphQL */ `
  mutation StockListUpdatePurchase(
    $input: UpdateLotteryOpeningBookPurchaseInput!
  ) {
    updateLotteryOpeningBookPurchase(input: $input) {
      bookId
    }
  }
`;

const DEALER_OPTIONS = /* GraphQL */ `
  query StockListDealerOptions {
    lotteryOpeningDealerOptions {
      id
      name
    }
  }
`;

const GAME_STATS = /* GraphQL */ `
  query StockListGameStats($input: LotteryInventoryGameStatsInput!) {
    lotteryInventoryGameStats(input: $input) {
      orgName
      items {
        gameCode
        bookCount
        remaining
        total
        faceAmount
        cost
      }
      remaining
      total
      faceAmount
      cost
    }
  }
`;

const BOARD = /* GraphQL */ `
  query StockListBoard($orgId: ID!) {
    lotteryStoreBoard(orgId: $orgId) {
      item {
        cashPoints {
          books {
            bookNo
            purchaseDealerName
            saleEligibility
          }
        }
      }
    }
  }
`;

interface Holding {
  org: { name: string };
  count: number;
  saleEligibility: string;
  stockedDays: number | null;
}

interface BookRow {
  id: string;
  bookNo: string;
  gameCode: string;
  state: string;
  source: string;
  purchasedAt: string | null;
  purchaseDealer: { id: string; name: string } | null;
  discontinuedState: string;
  daysToDiscontinued: number | null;
  holdings: Holding[];
}

interface BooksData {
  lotteryInventoryBooks: { items: BookRow[]; totalCount: number };
}

interface GameStatsData {
  lotteryInventoryGameStats: {
    orgName: string | null;
    items: {
      gameCode: string;
      bookCount: number;
      remaining: number;
      total: number;
      faceAmount: number;
      cost: number | null;
    }[];
    remaining: number;
    total: number;
    faceAmount: number;
    cost: number | null;
  };
}

const DAY_MS = 86_400_000;
const TAIPEI_OFFSET_MS = 8 * 3_600_000;

/** 台北今天 00:00 往後 `days` 天的時點(租戶時區預設 Asia/Taipei)。 */
function taipeiDayFromToday(days: number): Date {
  const taipeiNow = new Date(Date.now() + TAIPEI_OFFSET_MS);
  return new Date(
    Date.UTC(
      taipeiNow.getUTCFullYear(),
      taipeiNow.getUTCMonth(),
      taipeiNow.getUTCDate() + days,
    ) - TAIPEI_OFFSET_MS,
  );
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) =>
    String(from + index).padStart(3, "0"),
  );

function baseFields(now: Date): Record<string, unknown> {
  return {
    createdAt: now,
    updatedAt: now,
    createdBy: null,
    updatedBy: null,
    deletedAt: null,
  };
}

/** 庫存管理 + 期初建檔 + 店面管理(看板)的模組與權限(只寫進隔離的測試資料庫)。 */
async function seedAuthorization(connection: Connection) {
  const now = new Date();
  const modules = connection.collection("modules");
  const moduleDoc = (
    key: string,
    parentId: Types.ObjectId | null,
    route: string,
  ) => ({
    key,
    name: key,
    parentId,
    ancestors: parentId === null ? [] : [parentId],
    route,
    sidebarType: parentId === null ? "link" : "hidden",
    order: 1,
    enabled: true,
    isSystem: false,
    icon: null,
    settings: {},
    engine: "fixed",
    ...baseFields(now),
  });
  const { insertedId: listId } = await modules.insertOne(
    moduleDoc(INVENTORY_MODULE_KEYS.list, null, "inventory"),
  );
  await modules.insertOne(
    moduleDoc(INVENTORY_MODULE_KEYS.openingPage, listId, "opening-page"),
  );
  const { insertedId: storeId } = await modules.insertOne(
    moduleDoc("store", null, "store"),
  );
  const permission = (key: string, moduleId: Types.ObjectId) => ({
    key,
    moduleId,
    name: key,
    enabled: true,
    isSystem: false,
    settings: {},
    source: "seed",
    retiredAt: null,
    ...baseFields(now),
  });
  await connection
    .collection("permissions")
    .insertMany([
      ...Object.values(P).map((key) => permission(key, listId)),
      permission(STORE_PERMISSIONS.view, storeId),
    ]);
}

const bookNosOf = (rows: readonly BookRow[]) => rows.map((row) => row.bookNo);

let accountSequence = 0;

/**
 * 2026-12 客戶回饋批次 2(專案規格 7.3、6.2;期初建檔規格 5.3):庫存列表的停售日、合格銷售、已入庫天數、
 * 排序與篩選,期初建檔的批購甲類 / 批購日與 [編輯批購資料],依遊戲統計,看板卡片的甲類與合格銷售。
 * 打真的 GraphQL 端點、對真 MongoDB(TEST-07)。
 *
 * 組織樹:root ─ 租戶甲(含下層可見)─┬─ 中山店(對應乙類 B;B 的共同銷售人 = 甲類 A1)
 *                                  └─ 新竹店(沒有對應乙類)
 */
describe("庫存列表:停售日、合格銷售、入庫天數、依遊戲統計(GraphQL 端點 + 真 MongoDB)", () => {
  let api: AuthTestApp;
  let tenant: Types.ObjectId;
  let storeA: Types.ObjectId;
  let storeB: Types.ObjectId;
  let pointA: Types.ObjectId;
  let dealerA1: Types.ObjectId;
  let dealerA2: Types.ObjectId;
  /** 總部:庫存全部權限(看得到甲類)。 */
  let hq: string;
  /** 中山店店長:期初建檔 + 看成本;甲類沒共用給中山店 → 看不到。 */
  let managerA: string;
  /** 中山店店員:只綁庫存管理(沒有期初建檔、看成本)。 */
  let clerkA: string;
  /** 中山店看板。 */
  let boardA: string;
  const games: Record<string, Types.ObjectId> = {};
  const books: Record<string, string> = {};

  async function operatorToken(
    orgId: Types.ObjectId,
    moduleKeys: readonly string[],
    permissionKeys: readonly string[],
  ): Promise<string> {
    accountSequence += 1;
    const account = `stock-list-${String(accountSequence)}`;
    const userId = await createUser(api.connection, {
      account,
      password: PASSWORD,
      orgIds: [orgId],
    });
    await createRole(api.app, api.connection, {
      name: `庫存列表角色:${account}`,
      ownerOrgId: tenant,
      moduleKeys: [...moduleKeys],
      permissionKeys: [...permissionKeys],
      assignTo: [userId],
    });
    return login(api, account, PASSWORD);
  }

  async function insertGame(
    gameCode: string,
    discontinuedAt: Date | null,
  ): Promise<Types.ObjectId> {
    const now = new Date();
    const { insertedId } = await api.connection
      .collection("lottery_games")
      .insertOne({
        orgId: tenant,
        tenantId: tenant,
        moduleKey: "master-data",
        shareOrgs: [{ orgId: tenant, includeDescendants: true }],
        gameCode,
        name: `遊戲${gameCode}`,
        unitPrice: 200,
        ticketsPerBook: 100,
        bookPrice: 20_000,
        defaultRate: 92,
        color: null,
        status: "on_sale",
        discontinuedAt,
        ...baseFields(now),
      });
    return insertedId;
  }

  async function relationship(
    type: string,
    firstId: Types.ObjectId,
    secondId: Types.ObjectId,
  ) {
    await api.connection.collection("lottery_relationships").insertOne({
      orgId: tenant,
      tenantId: tenant,
      type,
      firstId,
      secondId,
      thirdId: null,
      meta: {},
      moduleKey: "dealers",
      ...baseFields(new Date()),
    });
  }

  /** 期初建檔一本(總部建):`counter` = 放店內櫃台,否則全部在庫存。 */
  async function openBook(
    key: string,
    game: string,
    orgId: Types.ObjectId,
    bookNo: string,
    options: {
      dealer?: Types.ObjectId;
      purchasedAt?: Date;
      counter?: boolean;
      lastTicketNo?: number;
      allSold?: boolean;
    } = {},
  ) {
    const lastTicketNo = options.lastTicketNo ?? 100;
    const all = range(1, lastTicketNo);
    // 期初建檔不收「全部已售」:留最後一張在庫存,建好再直接改成已售(= 售完的本)
    const sold = options.allSold === true ? all.slice(0, -1) : [];
    const unsold = options.allSold === true ? all.slice(-1) : all;
    const data = await ok<{ createLotteryOpeningBook: { bookId: string } }>(
      api,
      hq,
      CREATE,
      {
        input: {
          orgId: String(orgId),
          gameId: String(games[game]),
          bookNo,
          lastTicketNo,
          rate: 92,
          soldTicketNos: sold,
          skippedTicketNos: [],
          placements: [
            {
              cashPointId: options.counter === true ? String(pointA) : null,
              ticketNos: unsold,
            },
          ],
          ...(options.dealer === undefined
            ? {}
            : { purchaseDealerId: String(options.dealer) }),
          ...(options.purchasedAt === undefined
            ? {}
            : { purchasedAt: options.purchasedAt.toISOString() }),
        },
      },
    );
    if (options.allSold === true) {
      const bookId = new Types.ObjectId(data.createLotteryOpeningBook.bookId);
      await api.connection
        .collection("lottery_tickets")
        .updateMany({ bookId }, { $set: { status: "sold" } });
      await api.connection.collection("lottery_books").updateOne(
        { _id: bookId },
        {
          $inc: { "ticketCounts.stock": -1, "ticketCounts.sold": 1 },
        },
      );
    }
    books[key] = data.createLotteryOpeningBook.bookId;
  }

  const list = (token: string, input: Record<string, unknown>) =>
    ok<BooksData>(api, token, BOOKS, {
      input: { pageSize: 100, ...input },
    }).then((data) => data.lotteryInventoryBooks);

  beforeAll(async () => {
    api = await startAuthTestApp("scratch-lot-test-lottery-stock-list");
    await seedAuthorization(api.connection);
    tenant = await createOrg(api.connection, {
      name: "租戶甲",
      settings: { visibility: "subtree" },
    });
    storeA = await createOrg(api.connection, {
      name: "中山店",
      parentId: tenant,
    });
    storeB = await createOrg(api.connection, {
      name: "新竹店",
      parentId: tenant,
    });
    ({ insertedId: pointA } = await api.connection
      .collection("lottery_cash_points")
      .insertOne({
        orgId: storeA,
        tenantId: tenant,
        positionKey: "in-store-counter",
        name: "店內櫃台",
        order: 1,
        enabled: true,
        printerId: null,
        note: null,
        moduleKey: "master-data.cash-points",
        ...baseFields(new Date()),
      }));
    // 遊戲:已過停售日、10 天後停售(兩款同一天)、200 天後停售、沒有停售日
    games.past = await insertGame("5133", taipeiDayFromToday(-5));
    games.soon = await insertGame("5201", taipeiDayFromToday(10));
    games.sameDay = await insertGame("5198", taipeiDayFromToday(10));
    games.later = await insertGame("5164", taipeiDayFromToday(200));
    games.none = await insertGame("5150", null);
    // 經銷商:甲類 A1(中山店對應乙類的共同銷售人)、甲類 A2;乙類 B 對應中山店
    dealerA1 = await insertDealer(api.connection, tenant, { name: "陳志明" });
    dealerA2 = await insertDealer(api.connection, tenant, { name: "林大同" });
    const dealerB = await insertDealer(api.connection, tenant, {
      name: "中山店乙類",
      type: "b",
    });
    await relationship("org_lottery_dealer", storeA, dealerB);
    await relationship("lottery_dealer_lottery_dealer", dealerA1, dealerB);

    hq = await operatorToken(
      tenant,
      [INVENTORY_MODULE_KEYS.list, INVENTORY_MODULE_KEYS.openingPage],
      Object.values(P),
    );
    managerA = await operatorToken(
      storeA,
      [INVENTORY_MODULE_KEYS.list, INVENTORY_MODULE_KEYS.openingPage],
      [P.opening, P.showCost],
    );
    clerkA = await operatorToken(storeA, [INVENTORY_MODULE_KEYS.list], []);
    boardA = await operatorToken(storeA, ["store"], [STORE_PERMISSIONS.view]);

    await openBook("later", "later", storeA, "0071001", {
      dealer: dealerA1,
      purchasedAt: taipeiDayFromToday(-3),
      counter: true,
    });
    await openBook("soonA2", "soon", storeA, "0071002", {
      dealer: dealerA2,
      purchasedAt: taipeiDayFromToday(-1),
      counter: true,
    });
    await openBook("soonNone", "soon", storeA, "0071003", { counter: true });
    await openBook("soonSoldOut", "soon", storeA, "0071004", {
      allSold: true,
    });
    await openBook("pastB", "past", storeB, "0071005", { dealer: dealerA1 });
    await openBook("none", "none", storeA, "0071006", {
      dealer: dealerA1,
      purchasedAt: taipeiDayFromToday(-30),
    });
    // 迄號 101、沒標跳號 → 待標註 1 張
    await openBook("sameDay", "sameDay", storeA, "0071007", {
      dealer: dealerA1,
      purchasedAt: taipeiDayFromToday(-2),
      lastTicketNo: 101,
    });
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  describe("排序與停售日", () => {
    it("遊戲依停售日由近到遠(同一停售日同一名次、沒有停售日排最後),同一名次依批購日新到舊、沒有批購日排最後", async () => {
      const rows = await list(hq, { orgId: String(tenant) });
      expect(bookNosOf(rows.items)).toEqual([
        "0071005", // 已過停售日
        "0071002", // 10 天後:批購日 −1
        "0071007", // 10 天後(另一款同一天):批購日 −2
        "0071003", // 10 天後:沒有批購日(本編號小的在前)
        "0071004",
        "0071001", // 200 天後
        "0071006", // 沒有停售日
      ]);
    });

    it("停售日的標示同遊戲列表:即將停售帶剩幾天、已過停售日、其他正常", async () => {
      const rows = await list(hq, { orgId: String(tenant) });
      const byNo = new Map(rows.items.map((row) => [row.bookNo, row]));
      expect(byNo.get("0071002")).toMatchObject({
        discontinuedState: "expiring",
        daysToDiscontinued: 10,
      });
      expect(byNo.get("0071005")?.discontinuedState).toBe("expired");
      expect(byNo.get("0071001")?.discontinuedState).toBe("ok");
      expect(byNo.get("0071006")).toMatchObject({
        discontinuedState: "ok",
        daysToDiscontinued: null,
      });
    });

    it("篩選 30 天內停售 / 已過停售日(只算販售中的遊戲)", async () => {
      const expiring = await list(hq, {
        orgId: String(tenant),
        discontinued: "expiring",
      });
      expect(bookNosOf(expiring.items)).toEqual([
        "0071002",
        "0071007",
        "0071003",
        "0071004",
      ]);
      const expired = await list(hq, {
        orgId: String(tenant),
        discontinued: "expired",
      });
      expect(bookNosOf(expired.items)).toEqual(["0071005"]);
      await api.connection
        .collection("lottery_games")
        .updateOne({ _id: games.past }, { $set: { status: "discontinued" } });
      const afterStop = await list(hq, {
        orgId: String(tenant),
        discontinued: "expired",
      });
      expect(afterStop.totalCount).toBe(0);
      await api.connection
        .collection("lottery_games")
        .updateOne({ _id: games.past }, { $set: { status: "on_sale" } });
    });
  });

  describe("期初建檔的批購甲類、批購日", () => {
    it("填了就記在本上、庫存列表照常顯示;期初批購日進批購日篩選(E5)", async () => {
      const rows = await list(hq, {
        orgId: String(storeA),
        purchasedFrom: taipeiDayFromToday(-4).toISOString(),
      });
      expect(bookNosOf(rows.items)).toEqual(["0071002", "0071007", "0071001"]);
      expect(rows.items[0]).toMatchObject({
        source: "opening",
        purchaseDealer: { id: String(dealerA2) },
      });
      expect(rows.items[0]?.purchaseDealer?.name).toMatch(/^林大同 #/);
    });

    it("甲類選項只列操作者看得到的甲類(店長看不到沒共用的甲類;E1)", async () => {
      const forHq = await ok<{
        lotteryOpeningDealerOptions: { id: string; name: string }[];
      }>(api, hq, DEALER_OPTIONS);
      expect(
        forHq.lotteryOpeningDealerOptions
          .map((option) => option.id)
          .toSorted((a, b) => a.localeCompare(b)),
      ).toEqual(
        [String(dealerA1), String(dealerA2)].toSorted((a, b) =>
          a.localeCompare(b),
        ),
      );
      const forManager = await ok<{
        lotteryOpeningDealerOptions: { id: string }[];
      }>(api, managerA, DEALER_OPTIONS);
      expect(forManager.lotteryOpeningDealerOptions).toEqual([]);
      expect(
        await errorOf(api, managerA, CREATE, {
          input: {
            orgId: String(storeA),
            gameId: String(games.later),
            bookNo: "0071099",
            lastTicketNo: 100,
            rate: 92,
            soldTicketNos: [],
            skippedTicketNos: [],
            placements: [{ cashPointId: null, ticketNos: range(1, 100) }],
            purchaseDealerId: String(dealerA1),
          },
        }),
      ).toMatchObject({
        code: "VALIDATION_FAILED",
        fields: ["purchaseDealerId"],
      });
    });

    it("店長看不到的甲類:姓名空白(畫面寫「(看不到)」),合格照常判斷", async () => {
      const rows = await list(managerA, { orgId: String(storeA) });
      const soon = rows.items.find((row) => row.bookNo === "0071002");
      expect(soon?.purchaseDealer).toEqual({ id: String(dealerA2), name: "" });
      expect(soon?.holdings[0]?.saleEligibility).toBe("unqualified");
    });
  });

  describe("合格銷售", () => {
    it("每家持有的店:共同銷售人含批購甲類 = 合格、不含 = 不合格、沒批購甲類或分店沒對應乙類 = 不確定;售完沒有持有店", async () => {
      const rows = await list(hq, { orgId: String(tenant) });
      const eligibilityOf = (bookNo: string) =>
        rows.items
          .find((row) => row.bookNo === bookNo)
          ?.holdings.map((holding) => holding.saleEligibility);
      expect(eligibilityOf("0071001")).toEqual(["qualified"]);
      expect(eligibilityOf("0071002")).toEqual(["unqualified"]);
      expect(eligibilityOf("0071003")).toEqual(["unknown"]);
      expect(eligibilityOf("0071005")).toEqual(["unknown"]);
      expect(eligibilityOf("0071004")).toEqual([]);
    });

    it("篩選:選單一分店時依那家店;看全部分店時有一家符合就列;售完的本不列", async () => {
      const qualified = await list(hq, {
        orgId: String(storeA),
        saleEligibility: "qualified",
      });
      expect(bookNosOf(qualified.items)).toEqual([
        "0071007",
        "0071001",
        "0071006",
      ]);
      const unqualified = await list(hq, {
        orgId: String(storeA),
        saleEligibility: "unqualified",
      });
      expect(bookNosOf(unqualified.items)).toEqual(["0071002"]);
      const unknownA = await list(hq, {
        orgId: String(storeA),
        saleEligibility: "unknown",
      });
      expect(bookNosOf(unknownA.items)).toEqual(["0071003"]);
      const unknownAll = await list(hq, {
        orgId: String(tenant),
        saleEligibility: "unknown",
      });
      expect(bookNosOf(unknownAll.items)).toEqual(["0071005", "0071003"]);
    });
  });

  describe("已入庫天數", () => {
    it("取最早一次進到這家店;調入只算分店 = 調貨單收貨店的(作廢退回出貨店不算)", async () => {
      const bookId = new Types.ObjectId(books.later);
      const events = api.connection.collection("lottery_ticket_events");
      // 期初建檔改成 7 天前
      await events.updateMany(
        { bookId, type: TICKET_EVENT_TYPE.opening },
        { $set: { at: new Date(Date.now() - 7 * DAY_MS) } },
      );
      // 091–100 調到新竹店:3 天前點收(收貨店 = 新竹店);20 天前一筆「作廢退回」(收貨店是中山店)不算
      const submission = async (toBranch: Types.ObjectId) => {
        const { insertedId } = await api.connection
          .collection("form_submissions")
          .insertOne({
            orgId: storeA,
            formKey: "transfer",
            version: 1,
            values: { to_branch: String(toBranch) },
            status: "approved",
            sharedOrgIds: [],
            clientRequestId: `stock-list-${String(toBranch)}`,
            ...baseFields(new Date()),
          });
        return insertedId;
      };
      const toB = await submission(storeB);
      const toA = await submission(storeA);
      const moved = await api.connection
        .collection("lottery_tickets")
        .find({ bookId, ticketNo: { $in: range(91, 100) } })
        .toArray();
      await api.connection.collection("lottery_tickets").updateMany(
        { _id: { $in: moved.map((ticket) => ticket._id) } },
        {
          $set: {
            orgId: storeB,
            location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
          },
        },
      );
      await api.connection.collection("lottery_books").updateOne(
        { _id: bookId },
        {
          $addToSet: { holderOrgIds: storeB },
          $inc: { "ticketCounts.counter": -10, "ticketCounts.stock": 10 },
        },
      );
      const template = await events.findOne({ bookId });
      if (template === null) {
        throw new Error("需要期初建檔事件");
      }
      const rest: Record<string, unknown> = { ...template };
      delete rest._id;
      const transferIn = (
        ticketId: Types.ObjectId,
        daysAgo: number,
        refId: Types.ObjectId,
      ) => ({
        ...rest,
        orgId: storeB,
        eventId: `${String(ticketId)}-${String(refId)}`,
        ticketId,
        type: TICKET_EVENT_TYPE.transferIn,
        at: new Date(Date.now() - daysAgo * DAY_MS),
        to: {
          ...(rest.to as Record<string, unknown>),
          orgId: storeB,
          locationKind: TICKET_LOCATION_KIND.stock,
          cashPointId: null,
        },
        refType: "transfer",
        refId,
      });
      await events.insertMany(
        moved.flatMap((ticket) => [
          transferIn(ticket._id, 3, toB),
          transferIn(ticket._id, 20, toA),
        ]),
      );
      const rows = await list(hq, { orgId: String(tenant) });
      const later = rows.items.find((row) => row.bookNo === "0071001");
      expect(
        later?.holdings.map((holding) => [
          holding.org.name,
          holding.count,
          holding.stockedDays,
          holding.saleEligibility,
        ]),
      ).toEqual([
        ["中山店", 90, 7, "qualified"],
        ["新竹店", 10, 3, "unknown"],
      ]);
    });
  });

  describe("編輯批購資料(期初建檔的本)", () => {
    it("總部補填甲類與批購日:合格跟著變、留稽核(改前 / 改後)", async () => {
      const at = taipeiDayFromToday(-6);
      await ok(api, hq, UPDATE_PURCHASE, {
        input: {
          bookId: books.soonNone,
          purchaseDealerId: String(dealerA1),
          purchasedAt: at.toISOString(),
        },
      });
      const rows = await list(hq, { orgId: String(storeA) });
      const book = rows.items.find((row) => row.bookNo === "0071003");
      expect(book?.purchasedAt).toBe(at.toISOString());
      expect(book?.holdings[0]?.saleEligibility).toBe("qualified");
      const audit = await api.connection.collection("audit_logs").findOne({
        action: "inventory.opening-purchase-edit",
        targetId: new Types.ObjectId(books.soonNone),
      });
      expect(audit).toMatchObject({
        before: { purchaseDealerId: null, purchasedAt: null },
        after: { purchaseDealerId: String(dealerA1), purchasedAt: at },
      });
    });

    it("店長只改批購日:沿用看不到的甲類照樣存得進去;清空甲類 = 不確定", async () => {
      await ok(api, managerA, UPDATE_PURCHASE, {
        input: {
          bookId: books.soonA2,
          purchaseDealerId: String(dealerA2),
          purchasedAt: taipeiDayFromToday(-1).toISOString(),
        },
      });
      await ok(api, managerA, UPDATE_PURCHASE, {
        input: { bookId: books.soonA2, purchaseDealerId: null },
      });
      const rows = await list(hq, { orgId: String(storeA) });
      const book = rows.items.find((row) => row.bookNo === "0071002");
      expect(book?.purchaseDealer).toBeNull();
      expect(book?.purchasedAt).toBeNull();
      expect(book?.holdings[0]?.saleEligibility).toBe("unknown");
    });

    it("擋下:進貨的本、批購日晚於今天、沒有 inventory.opening", async () => {
      const bookId = new Types.ObjectId(books.none);
      await api.connection
        .collection("lottery_books")
        .updateOne({ _id: bookId }, { $set: { source: "purchase" } });
      expect(
        await errorOf(api, hq, UPDATE_PURCHASE, {
          input: { bookId: books.none, purchaseDealerId: String(dealerA1) },
        }),
      ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["bookId"] });
      await api.connection
        .collection("lottery_books")
        .updateOne({ _id: bookId }, { $set: { source: "opening" } });
      expect(
        await errorOf(api, hq, UPDATE_PURCHASE, {
          input: {
            bookId: books.none,
            purchasedAt: taipeiDayFromToday(2).toISOString(),
          },
        }),
      ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["purchasedAt"] });
      expect(
        await errorOf(api, clerkA, UPDATE_PURCHASE, {
          input: { bookId: books.none },
        }),
      ).toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("依遊戲統計", () => {
    it("選中山店:只算中山店的剩餘(扣待標註)、總張數算整本、面額金額與批購成本;售完的本不算", async () => {
      const data = await ok<GameStatsData>(api, managerA, GAME_STATS, {
        input: { orgId: String(storeA) },
      });
      const stats = data.lotteryInventoryGameStats;
      expect(stats.items).toEqual([
        {
          gameCode: "5150",
          bookCount: 1,
          remaining: 100,
          total: 100,
          faceAmount: 20_000,
          cost: 18_400,
        },
        {
          // 091–100 調到新竹店:剩餘只算中山店的 90 張,總張數算整本
          gameCode: "5164",
          bookCount: 1,
          remaining: 90,
          total: 100,
          faceAmount: 18_000,
          cost: 16_560,
        },
        {
          // 迄號 101、待標註 1 張:剩餘 100
          gameCode: "5198",
          bookCount: 1,
          remaining: 100,
          total: 100,
          faceAmount: 20_000,
          cost: 18_400,
        },
        {
          gameCode: "5201",
          bookCount: 2,
          remaining: 200,
          total: 200,
          faceAmount: 40_000,
          cost: 36_800,
        },
      ]);
      expect(stats).toMatchObject({
        orgName: "中山店",
        remaining: 490,
        total: 500,
        faceAmount: 98_000,
        cost: 90_160,
      });
    });

    it("沒有 inventory.show-cost:批購成本是 null;選全部 = 含新竹店", async () => {
      const data = await ok<GameStatsData>(api, clerkA, GAME_STATS, {
        input: { orgId: String(storeA) },
      });
      expect(data.lotteryInventoryGameStats.cost).toBeNull();
      expect(
        data.lotteryInventoryGameStats.items.every((row) => row.cost === null),
      ).toBe(true);
      const all = await ok<GameStatsData>(api, hq, GAME_STATS, {
        input: { orgId: String(tenant) },
      });
      expect(all.lotteryInventoryGameStats.remaining).toBe(600);
    });

    it("零散本(2026-12 客戶回饋批次 6):未進貨的張不算剩餘、總張數、持有,也不算入庫;未進貨也不變成待標註", async () => {
      // 新竹店一本 5150、迄號 101:#001–060 在庫存,#061–101 未進貨(41 張)→ 待標註 = 101 − 100 − 0 − 41 → 0
      await openBook("scattered", "none", storeB, "0071009", {
        lastTicketNo: 101,
      });
      const bookId = new Types.ObjectId(books.scattered);
      await api.connection
        .collection("lottery_tickets")
        .updateMany(
          { bookId, ticketNo: { $in: range(61, 101) } },
          { $set: { status: "not_purchased" } },
        );
      await api.connection.collection("lottery_books").updateOne(
        { _id: bookId },
        {
          $inc: {
            "ticketCounts.stock": -41,
            "ticketCounts.notPurchased": 41,
          },
        },
      );
      const data = await ok<GameStatsData>(api, hq, GAME_STATS, {
        input: { orgId: String(storeB) },
      });
      expect(
        data.lotteryInventoryGameStats.items.find(
          (row) => row.gameCode === "5150",
        ),
      ).toEqual({
        gameCode: "5150",
        bookCount: 1,
        remaining: 60,
        total: 60,
        faceAmount: 12_000,
        cost: 11_040,
      });
      const rows = await list(hq, { orgId: String(storeB) });
      const scattered = rows.items.find((row) => row.bookNo === "0071009");
      // 持有只算未售的 60 張;入庫天數照期初建檔(今天)算
      expect(
        scattered?.holdings.map((holding) => [
          holding.org.name,
          holding.count,
          holding.stockedDays,
        ]),
      ).toEqual([["新竹店", 60, 0]]);
    });
  });

  describe("看板卡片", () => {
    it("每張卡片帶批購甲類與這家店的合格銷售;看不到的甲類姓名空白、沒有甲類 = null", async () => {
      const data = await ok<{
        lotteryStoreBoard: {
          item: {
            cashPoints: {
              books: {
                bookNo: string;
                purchaseDealerName: string | null;
                saleEligibility: string;
              }[];
            }[];
          };
        };
      }>(api, boardA, BOARD, { orgId: String(storeA) });
      const cards = data.lotteryStoreBoard.item.cashPoints.flatMap(
        (point) => point.books,
      );
      expect(
        cards.toSorted((a, b) => a.bookNo.localeCompare(b.bookNo)),
      ).toEqual([
        {
          bookNo: "0071001",
          purchaseDealerName: "",
          saleEligibility: "qualified",
        },
        {
          bookNo: "0071002",
          purchaseDealerName: null,
          saleEligibility: "unknown",
        },
        {
          bookNo: "0071003",
          purchaseDealerName: "",
          saleEligibility: "qualified",
        },
      ]);
    });
  });
});
