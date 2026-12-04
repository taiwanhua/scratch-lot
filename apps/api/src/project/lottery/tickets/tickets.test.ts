import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { getModelToken } from "@nestjs/mongoose";
import type { Model, Types } from "mongoose";

import {
  TICKET_EVENT_TYPE,
  TICKET_LOCATION_KIND,
  TICKET_STATUS,
} from "@repo/domain/project/lottery";

import {
  type AuthTestApp,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg, newObjectId } from "../../../auth/test-support/fixtures";
import { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import { TransactionService } from "../../../database/transaction";
import { LotteryAllocation } from "../../database/lottery-inventory/lottery-allocation.schema";
import { LotteryBook } from "../../database/lottery-inventory/lottery-book.schema";
import {
  LotteryBooksRepository,
  LotteryTicketEventsRepository,
  LotteryTicketsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import { LotteryTicketEvent } from "../../database/lottery-inventory/lottery-ticket-event.schema";
import { LotteryTicket } from "../../database/lottery-inventory/lottery-ticket.schema";
import { isGameInUse } from "../games/game-usage";
import { StocktakeFacts } from "../stocktake/stocktake-facts";
import { LotteryAllocationsService } from "./allocations.service";
import { LotteryBooksService } from "./books.service";
import { TicketLedgerService } from "./ticket-ledger.service";
import type { LedgerContext, TicketEventInput } from "./ticket-ledger.types";
import { WholesaleLedger, wholesaleLockOf } from "./wholesale-ledger.service";

interface TicketRow {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  ticketNo: string;
  status: string;
  version: number;
  unitCost: number;
  lockedBy: unknown;
}

function byText(left: string, right: string): number {
  return left.localeCompare(right, "zh-Hant");
}

/** 第一張。 */
function firstOf(tickets: readonly TicketRow[]): TicketRow {
  const [first] = tickets;
  if (!first) {
    throw new Error("沒有張");
  }
  return first;
}

function own(operator: OperatorContext): LedgerContext {
  return { operator };
}

function saleOf(
  ticket: TicketRow,
  overrides: Partial<TicketEventInput> = {},
): TicketEventInput {
  return {
    ticketId: ticket._id,
    expectedVersion: ticket.version,
    expectedStatuses: [TICKET_STATUS.unsold],
    type: TICKET_EVENT_TYPE.sale,
    amount: 200,
    cashEffect: "increase",
    patch: {
      status: TICKET_STATUS.sold,
      sold: { at: new Date(), source: "scan" },
    },
    ...overrides,
  };
}

/** 依張數賣一張(已售·未對號、來源 count)。 */
function countSaleOf(ticket: TicketRow): TicketEventInput {
  return saleOf(ticket, {
    refType: "count_sale",
    patch: {
      status: TICKET_STATUS.sold,
      sold: { at: new Date(), source: "count" },
      unmatched: true,
    },
  });
}

/** 呼叫並取錯誤的 extensions(GraphQLError)。 */
async function extensionsOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return (error as { extensions?: unknown }).extensions;
  }
  throw new Error("預期要失敗");
}

/**
 * 張數核心(專案規格 7.1、7.2、7.6、第 17 章共通原則):帳本服務、本的建立、預計要給本數,
 * 對真 MongoDB(replica set,交易)直接呼叫 service(TEST-07)。操作者上下文手寫(形狀同登入線)。
 *
 * 組織樹:root ─┬─ 租戶甲 ─┬─ 北區 ─┬─ 甲一店
 *              │          │        └─ 甲二店
 *              │          └─ 甲三店
 *              └─ 租戶乙 ─┬─ 乙一店
 *                         └─ 乙二店
 */
describe("張數核心(帳本 + 本 + 預計要給本數)", () => {
  let api: AuthTestApp;
  let tenant: Types.ObjectId;
  let region: Types.ObjectId;
  let storeA: Types.ObjectId;
  let storeB: Types.ObjectId;
  let storeC: Types.ObjectId;
  let tenantB: Types.ObjectId;
  let storeB1: Types.ObjectId;
  let storeB2: Types.ObjectId;
  let gameId: Types.ObjectId;
  let gameOfTenantB: Types.ObjectId;
  let transactions: TransactionService;
  let ledger: TicketLedgerService;
  let booksService: LotteryBooksService;
  let allocations: LotteryAllocationsService;
  let bookSequence = 100_000;

  function model<T>(name: string): Model<T> {
    return api.app.get<Model<T>>(getModelToken(name));
  }

  /** 分店人員(所屬 = 那家店,可見範圍 = 那家店)。 */
  function storeOperator(orgId: Types.ObjectId): OperatorContext {
    const tenantOf = [storeB1, storeB2].some((id) => id.equals(orgId))
      ? tenantB
      : tenant;
    const ancestors = [storeA, storeB].some((id) => id.equals(orgId))
      ? [tenant, region]
      : [tenantOf];
    return {
      actorId: newObjectId(),
      currentOrgId: orgId,
      visibleOrgIds: [orgId],
      managedOrgIds: [],
      memberOrgIds: [orgId],
      roleIds: [],
      memberTenants: [
        {
          tenantId: tenantOf,
          memberOrgIds: [orgId],
          ancestorOrgIds: ancestors,
        },
      ],
    };
  }

  /** 總部(最上層組織,可見範圍 = 整個租戶甲)。 */
  function headquarters(): OperatorContext {
    const all = [tenant, region, storeA, storeB, storeC];
    return {
      actorId: newObjectId(),
      currentOrgId: tenant,
      visibleOrgIds: all,
      managedOrgIds: all,
      memberOrgIds: [tenant],
      roleIds: [],
      memberTenants: [
        { tenantId: tenant, memberOrgIds: [tenant], ancestorOrgIds: [] },
      ],
    };
  }

  /** 中間層(北區)的人:可見範圍 = 北區與底下兩家店。 */
  function regionManager(): OperatorContext {
    return {
      actorId: newObjectId(),
      currentOrgId: region,
      visibleOrgIds: [region, storeA, storeB],
      managedOrgIds: [region, storeA, storeB],
      memberOrgIds: [region],
      roleIds: [],
      memberTenants: [
        { tenantId: tenant, memberOrgIds: [region], ancestorOrgIds: [tenant] },
      ],
    };
  }

  /** 同時屬於兩個租戶的人:甲一店與乙一店。 */
  function twoTenantPerson(): OperatorContext {
    return {
      actorId: newObjectId(),
      currentOrgId: storeA,
      visibleOrgIds: [storeA, storeB1],
      managedOrgIds: [],
      memberOrgIds: [storeA, storeB1],
      roleIds: [],
      memberTenants: [
        {
          tenantId: tenant,
          memberOrgIds: [storeA],
          ancestorOrgIds: [tenant, region],
        },
        {
          tenantId: tenantB,
          memberOrgIds: [storeB1],
          ancestorOrgIds: [tenantB],
        },
      ],
    };
  }

  async function insertGame(
    tenantId: Types.ObjectId,
    gameCode: string,
  ): Promise<Types.ObjectId> {
    const now = new Date();
    const { insertedId } = await api.connection
      .collection("lottery_games")
      .insertOne({
        orgId: tenantId,
        tenantId,
        moduleKey: "master-data",
        shareOrgs: [{ orgId: tenantId, includeDescendants: true }],
        gameCode,
        name: "發大財",
        unitPrice: 200,
        ticketsPerBook: 100,
        bookPrice: 20_000,
        defaultRate: 92,
        color: null,
        status: "on_sale",
        createdAt: now,
        updatedAt: now,
        createdBy: null,
        updatedBy: null,
        deletedAt: null,
      });
    return insertedId;
  }

  async function receiveBook(
    overrides: {
      lastTicketNo?: number;
      orgId?: Types.ObjectId;
      game?: Types.ObjectId;
    } = {},
  ): Promise<Types.ObjectId> {
    bookSequence += 1;
    const orgId = overrides.orgId ?? storeA;
    const { book } = await transactions.withTransaction((session) =>
      booksService.createBook(session, storeOperator(orgId), {
        orgId,
        gameId: overrides.game ?? gameId,
        bookNo: String(bookSequence).padStart(6, "0"),
        lastTicketNo: overrides.lastTicketNo ?? 100,
        rate: 92,
        cost: 18_400,
      }),
    );
    return book._id;
  }

  async function ticketsOf(bookId: Types.ObjectId): Promise<TicketRow[]> {
    return api.connection
      .collection<TicketRow>("lottery_tickets")
      .find({ bookId })
      .sort({ ticketNo: 1 })
      .toArray();
  }

  async function firstTicket(bookId: Types.ObjectId): Promise<TicketRow> {
    const [ticket] = await ticketsOf(bookId);
    if (!ticket) {
      throw new Error("沒有張");
    }
    return ticket;
  }

  async function ticketById(id: Types.ObjectId): Promise<TicketRow | null> {
    return api.connection
      .collection<TicketRow>("lottery_tickets")
      .findOne({ _id: id });
  }

  async function eventCount(ticketId: Types.ObjectId): Promise<number> {
    return api.connection
      .collection("lottery_ticket_events")
      .countDocuments({ ticketId });
  }

  /** 甲一店還在店裡的前 N 張調出 → 甲二店調入(調入由甲二店的人寫,張還在甲一店:跨店例外寫入)。 */
  async function transfer(
    bookId: Types.ObjectId,
    count: number,
  ): Promise<void> {
    const inStoreA = await ticketsOf(bookId);
    const moving = inStoreA
      .filter((ticket) => ticket.orgId.equals(storeA))
      .slice(0, count);
    await transactions.withTransaction((session) =>
      ledger.applyTicketEvents(
        session,
        own(storeOperator(storeA)),
        moving.map((ticket) => ({
          ticketId: ticket._id,
          expectedVersion: ticket.version,
          type: TICKET_EVENT_TYPE.transferOut,
          patch: {
            location: {
              kind: TICKET_LOCATION_KIND.inTransit,
              cashPointId: null,
            },
          },
        })),
      ),
    );
    await transactions.withTransaction((session) =>
      ledger.applyTicketEvents(
        session,
        { operator: storeOperator(storeB), crossStoreTenantId: tenant },
        moving.map((ticket) => ({
          ticketId: ticket._id,
          expectedVersion: ticket.version + 1,
          type: TICKET_EVENT_TYPE.transferIn,
          patch: {
            orgId: storeB,
            location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
          },
        })),
      ),
    );
  }

  beforeAll(async () => {
    api = await startAuthTestApp("scratch-lot-test-lottery-tickets");
    tenant = await createOrg(api.connection, { name: "租戶甲" });
    region = await createOrg(api.connection, {
      name: "北區",
      parentId: tenant,
    });
    storeA = await createOrg(api.connection, {
      name: "甲一店",
      parentId: region,
    });
    storeB = await createOrg(api.connection, {
      name: "甲二店",
      parentId: region,
    });
    storeC = await createOrg(api.connection, {
      name: "甲三店",
      parentId: tenant,
    });
    tenantB = await createOrg(api.connection, { name: "租戶乙" });
    storeB1 = await createOrg(api.connection, {
      name: "乙一店",
      parentId: tenantB,
    });
    storeB2 = await createOrg(api.connection, {
      name: "乙二店",
      parentId: tenantB,
    });
    gameId = await insertGame(tenant, "5164");
    gameOfTenantB = await insertGame(tenantB, "5164");
    transactions = api.app.get(TransactionService);
    ledger = api.app.get(TicketLedgerService);
    booksService = api.app.get(LotteryBooksService);
    allocations = api.app.get(LotteryAllocationsService);
    // 唯一索引(事件 id、本編號)要先建好
    await Promise.all([
      model(LotteryBook.name).init(),
      model(LotteryTicket.name).init(),
      model(LotteryTicketEvent.name).init(),
      model(LotteryAllocation.name).init(),
    ]);
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  describe("createBook(規格 7.1)", () => {
    it("迄號 < 標準張數或 > 999 → 擋下", async () => {
      for (const lastTicketNo of [99, 1000]) {
        const extensions = await extensionsOf(receiveBook({ lastTicketNo }));
        expect(extensions).toMatchObject({
          code: "VALIDATION_FAILED",
          fields: ["lastTicketNo"],
          reason: "LAST_TICKET_NO_OUT_OF_RANGE",
        });
      }
    });

    it("迄號 103、標準 100 → 待標註 3;本號補 0、起號 001、單張成本 = 成本 ÷ 標準張數、每張一筆進貨事件", async () => {
      const operator = storeOperator(storeA);
      const result = await transactions.withTransaction((session) =>
        booksService.createBook(session, operator, {
          orgId: storeA,
          gameId,
          bookNo: "056527",
          lastTicketNo: 103,
          rate: 92,
          cost: 18_400.4,
        }),
      );
      expect(result.pendingSkipCount).toBe(3);
      expect(result.book).toMatchObject({
        bookNo: "0056527",
        bookKey: "5164-0056527",
        gameCode: "5164",
        firstTicketNo: "001",
        lastTicketNo: "103",
        standardTickets: 100,
        cost: 18_400,
        status: "normal",
      });
      expect(String(result.book.orgId)).toBe(String(storeA));
      const tickets = await ticketsOf(result.book._id);
      expect(tickets).toHaveLength(103);
      expect(tickets[0]?.ticketNo).toBe("001");
      expect(tickets[102]?.ticketNo).toBe("103");
      expect(tickets[0]?.unitCost).toBe(184);
      expect(
        tickets.every(
          (ticket) => ticket.version === 1 && ticket.orgId.equals(storeA),
        ),
      ).toBe(true);
      const purchases = await api.connection
        .collection("lottery_ticket_events")
        .find({ bookId: result.book._id, type: TICKET_EVENT_TYPE.purchase })
        .toArray();
      expect(purchases).toHaveLength(103);
      expect(String(purchases[0]?.by)).toBe(String(operator.actorId));
      // 進貨事件記成本快照(點收時的單張成本)
      expect(
        purchases.every((event) => event.cost === result.book.cost / 100),
      ).toBe(true);
      // 待標註的跳號(拆本前)實體不存在:總張數、持有張數都是標準張數(使用者 10/27 定案甲)
      await expect(
        booksService.statsOf(operator, result.book._id),
      ).resolves.toMatchObject({
        pendingSkipCount: 3,
        remainingCount: 100,
        totalCount: 100,
        state: "unopened",
        holdings: [{ orgId: String(storeA), count: 100 }],
      });
      // 同一本再點收一次(別的分店也一樣)→ 擋下
      const duplicate = await extensionsOf(
        transactions.withTransaction((session) =>
          booksService.createBook(session, storeOperator(storeB), {
            orgId: storeB,
            gameId,
            bookNo: "0056527",
            lastTicketNo: 100,
            rate: 92,
            cost: 18_400,
          }),
        ),
      );
      expect(duplicate).toMatchObject({ reason: "BOOK_KEY_DUPLICATE" });
      // 有本之後遊戲就是「有庫存」
      expect(await isGameInUse(tenant, gameId)).toBe(true);
    });

    it("零散進貨:只有進的張是未售、寫進貨事件;其他張未進貨、不算總張數 / 剩餘 / 持有,之後點收改未售可在別店", async () => {
      const operator = storeOperator(storeA);
      const purchased = Array.from({ length: 40 }, (_, index) =>
        String(61 + index).padStart(3, "0"),
      );
      const result = await transactions.withTransaction((session) =>
        booksService.createBook(session, operator, {
          orgId: storeA,
          gameId,
          bookNo: "056600",
          lastTicketNo: 100,
          rate: 92,
          cost: 7360,
          unitCost: 184,
          purchasedTicketNos: purchased,
        }),
      );
      expect(result.pendingSkipCount).toBe(0);
      expect(result.book.ticketCounts).toMatchObject({
        stock: 40,
        notPurchased: 60,
      });
      const tickets = await ticketsOf(result.book._id);
      expect(tickets).toHaveLength(100);
      expect(
        tickets.filter((ticket) => ticket.status === "not_purchased"),
      ).toHaveLength(60);
      expect(tickets[60]).toMatchObject({ status: "unsold", unitCost: 184 });
      const purchases = await api.connection
        .collection("lottery_ticket_events")
        .countDocuments({ bookId: result.book._id });
      expect(purchases).toBe(40);
      await expect(
        booksService.statsOf(operator, result.book._id),
      ).resolves.toMatchObject({
        pendingSkipCount: 0,
        remainingCount: 40,
        totalCount: 40,
        state: "unopened",
        holdings: [{ orgId: String(storeA), count: 40 }],
      });
      // 第二批由甲二店點收 #001–010:未進貨 → 未售、換到甲二店,持有分店兩家
      const second = tickets.slice(0, 10);
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(
          session,
          { operator: storeOperator(storeB), crossStoreTenantId: tenant },
          second.map((ticket) => ({
            ticketId: ticket._id,
            expectedVersion: ticket.version,
            expectedStatuses: ["not_purchased"],
            type: TICKET_EVENT_TYPE.purchase,
            patch: {
              status: "unsold",
              orgId: storeB,
              location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
              unitCost: 180,
            },
          })),
        ),
      );
      const book = await api.connection
        .collection<{
          holderOrgIds: Types.ObjectId[];
          ticketCounts: Record<string, number>;
        }>("lottery_books")
        .findOne({ _id: result.book._id });
      expect(book?.ticketCounts).toMatchObject({ stock: 50, notPurchased: 50 });
      expect(book?.holderOrgIds.map(String).toSorted(byText)).toEqual(
        [String(storeA), String(storeB)].toSorted(byText),
      );
    });

    it("點收分店不在點收人的可見範圍 → 寫不進去", async () => {
      await expect(
        transactions.withTransaction((session) =>
          booksService.createBook(session, storeOperator(storeA), {
            orgId: storeB,
            gameId,
            bookNo: "777777",
            lastTicketNo: 100,
            rate: 92,
            cost: 18_400,
          }),
        ),
      ).rejects.toThrow();
    });
  });

  describe("帳本(第 17 章共通原則)", () => {
    it("同一張同時兩個條件更新 → 一個成功、一個 CONFLICT", async () => {
      const ticket = await firstTicket(await receiveBook());
      const results = await Promise.allSettled([
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
            saleOf(ticket),
          ]),
        ),
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
            saleOf(ticket),
          ]),
        ),
      ]);
      const rejected = results.filter(
        (result): result is PromiseRejectedResult =>
          result.status === "rejected",
      );
      expect(
        results.filter((result) => result.status === "fulfilled"),
      ).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({
        extensions: {
          code: "CONFLICT",
          reason: "TICKET_ALREADY_PROCESSED",
          ticketIds: [String(ticket._id)],
        },
      });
      expect(await ticketById(ticket._id)).toMatchObject({
        status: "sold",
        version: 2,
      });
      // 進貨 1 筆 + 售出 1 筆
      expect(await eventCount(ticket._id)).toBe(2);
    });

    it("同一事件 id 重送 → 不重複寫入;同時重送時後到的回 CONFLICT", async () => {
      const ticket = await firstTicket(await receiveBook());
      const clerk = storeOperator(storeA);
      const first = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(clerk), [saleOf(ticket)]),
      );
      const resent = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(clerk), [saleOf(ticket)]),
      );
      expect(first).toEqual([
        {
          ticketId: String(ticket._id),
          eventId: `${String(ticket._id)}:2`,
          version: 2,
          applied: true,
        },
      ]);
      expect(resent).toEqual([{ ...first[0], applied: false }]);
      expect(await eventCount(ticket._id)).toBe(2);
      expect(await ticketById(ticket._id)).toMatchObject({ version: 2 });
    });

    it("目前狀態與事件同一交易:事件寫入失敗 → 狀態不變", async () => {
      const ticket = await firstTicket(await receiveBook());
      const events = api.app.get(LotteryTicketEventsRepository);
      const spy = jest
        .spyOn(events, "createMany")
        .mockRejectedValueOnce(new Error("注入的事件寫入失敗"));
      try {
        await expect(
          transactions.withTransaction((session) =>
            ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
              saleOf(ticket),
            ]),
          ),
        ).rejects.toThrow("注入的事件寫入失敗");
      } finally {
        spy.mockRestore();
      }
      expect(await ticketById(ticket._id)).toMatchObject({
        status: "unsold",
        version: 1,
      });
      expect(await eventCount(ticket._id)).toBe(1);
    });

    it("金額不是正數 → 擋下", async () => {
      const ticket = await firstTicket(await receiveBook());
      const extensions = await extensionsOf(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
            saleOf(ticket, { amount: -200 }),
          ]),
        ),
      );
      expect(extensions).toMatchObject({
        code: "VALIDATION_FAILED",
        fields: ["amount"],
      });
    });

    it("操作者自己的範圍:別家店的人動不到這張(CONFLICT)", async () => {
      const ticket = await firstTicket(await receiveBook());
      await expect(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeB)), [
            saleOf(ticket),
          ]),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
    });

    it("鎖定時不能賣;鎖定 / 解除回新版本、用掉一個版本不寫事件;同一個鎖的單據可以動", async () => {
      const bookId = await receiveBook();
      const ticket = await firstTicket(bookId);
      const operator = storeOperator(storeA);
      const clerk = own(operator);
      const lock = { refType: "transfer" as const, refId: newObjectId() };
      const locked = await transactions.withTransaction((session) =>
        ledger.lockTickets(session, operator, [ticket._id], lock),
      );
      expect(locked).toEqual([
        { ticketId: String(ticket._id), version: 2, changed: true },
      ]);
      // 重送鎖定:版本不變
      const again = await transactions.withTransaction((session) =>
        ledger.lockTickets(session, operator, [ticket._id], lock),
      );
      expect(again).toEqual([
        { ticketId: String(ticket._id), version: 2, changed: false },
      ]);
      expect(await eventCount(ticket._id)).toBe(1);
      const book = await api.connection
        .collection<{ lockedTicketCount: number }>("lottery_books")
        .findOne({ _id: bookId });
      expect(book?.lockedTicketCount).toBe(1);
      await expect(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, clerk, [
            saleOf({ ...ticket, version: 2 }),
          ]),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
      // 別的單據要鎖 → CONFLICT
      await expect(
        transactions.withTransaction((session) =>
          ledger.lockTickets(session, operator, [ticket._id], {
            ...lock,
            refId: newObjectId(),
          }),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
      // 調貨單自己鎖住的張可以寫調出
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, clerk, [
          {
            ticketId: ticket._id,
            expectedVersion: 2,
            allowLockedBy: lock,
            type: TICKET_EVENT_TYPE.transferOut,
            patch: {
              location: {
                kind: TICKET_LOCATION_KIND.inTransit,
                cashPointId: null,
              },
            },
            refType: "transfer",
            refId: lock.refId,
          },
        ]),
      );
      const unlocked = await transactions.withTransaction((session) =>
        ledger.unlockTickets(session, operator, [ticket._id], lock),
      );
      expect(unlocked).toEqual([
        { ticketId: String(ticket._id), version: 4, changed: true },
      ]);
      expect(await ticketById(ticket._id)).toMatchObject({
        lockedBy: null,
        version: 4,
      });
      const afterUnlock = await api.connection
        .collection<{ lockedTicketCount: number }>("lottery_books")
        .findOne({ _id: bookId });
      expect(afterUnlock?.lockedTicketCount).toBe(0);
    });
  });

  /** 租戶甲的租戶邊界上下文。 */
  function reader(): Promise<OperatorContext> {
    return tenantBoundaryContext(api.app.get(OrgsRepository), null, tenant);
  }

  function wholesale(): WholesaleLedger {
    return api.app.get(WholesaleLedger);
  }

  /** 甲一店看到的本的狀態。 */
  async function stateOf(bookId: Types.ObjectId): Promise<string> {
    const stats = await booksService.statsOf(storeOperator(storeA), bookId);
    return stats.state;
  }

  describe("批售(規格 21.5、21.9 帳本與鎖定的部分)", () => {
    interface WholesaleEvent {
      type: string;
      at: Date;
      by: Types.ObjectId | null;
      amount: number;
      cost: number;
      refType: string | null;
      refId: Types.ObjectId | null;
      reasonKey: string | null;
      from: { status: string };
      to: { status: string; orgId: Types.ObjectId; locationKind: string };
    }
    const bookOf = (bookId: Types.ObjectId) =>
      api.connection
        .collection<{
          ticketCounts: Record<string, number>;
          lockedTicketCount: number;
          firstOpenedAt: Date | null;
          holderOrgIds: Types.ObjectId[];
        }>("lottery_books")
        .findOne({ _id: bookId });
    const eventsOf = (bookId: Types.ObjectId, type: string) =>
      api.connection
        .collection<WholesaleEvent>("lottery_ticket_events")
        .find({ bookId, type })
        .toArray();

    async function lockBook(
      bookId: Types.ObjectId,
      submissionId: Types.ObjectId,
    ): Promise<void> {
      const tickets = await ticketsOf(bookId);
      await transactions.withTransaction((session) =>
        ledger.lockTicketsInTenant(
          session,
          tenant,
          tickets.map((ticket) => ticket._id),
          wholesaleLockOf(submissionId),
        ),
      );
    }

    async function ship(
      submissionId: Types.ObjectId,
      bookIds: readonly Types.ObjectId[],
      actorId: Types.ObjectId | null = null,
    ): Promise<void> {
      const context = await reader();
      await transactions.withTransaction((session) =>
        wholesale().ship(
          {
            session,
            reader: context,
            tenantId: tenant,
            submissionId,
            actorId,
          },
          bookIds.map((bookId) => ({ bookId, amount: 18_600, tickets: 100 })),
        ),
      );
    }

    it("#3 / #16:批售中的張不能賣;已被調貨單鎖住的張不能再被批售單鎖", async () => {
      const bookId = await receiveBook();
      const submissionId = newObjectId();
      await lockBook(bookId, submissionId);
      expect(await bookOf(bookId)).toMatchObject({ lockedTicketCount: 100 });
      const ticket = firstOf(await ticketsOf(bookId));
      await expect(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
            saleOf(ticket),
          ]),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });

      const other = await receiveBook();
      const onTransfer = await ticketsOf(other);
      await transactions.withTransaction((session) =>
        ledger.lockTicketsInTenant(
          session,
          tenant,
          onTransfer.map((ticket) => ticket._id),
          { refType: "transfer", refId: newObjectId() },
        ),
      );
      await expect(lockBook(other, submissionId)).rejects.toMatchObject({
        extensions: { code: "CONFLICT" },
      });
    });

    it("出貨 → 已批售、解鎖、所在分店不變;取消 → 未售、庫存、仍未拆、成本不變", async () => {
      const first = await receiveBook();
      const second = await receiveBook();
      const submissionId = newObjectId();
      const actorId = newObjectId();
      await lockBook(first, submissionId);
      await lockBook(second, submissionId);
      await ship(submissionId, [first, second], actorId);
      for (const bookId of [first, second]) {
        const book = await bookOf(bookId);
        expect(book?.ticketCounts).toMatchObject({
          wholesaled: 100,
          stock: 0,
          sold: 0,
        });
        expect(book?.lockedTicketCount).toBe(0);
        expect(book?.holderOrgIds.map(String)).toEqual([String(storeA)]);
        const events = await eventsOf(bookId, "wholesale");
        expect(events).toHaveLength(100);
        expect(events[0]).toMatchObject({
          amount: 186,
          cost: 184,
          refType: "wholesale",
          refId: submissionId,
          by: actorId,
          from: { status: "unsold" },
          to: { status: "wholesaled", orgId: storeA, locationKind: "stock" },
        });
      }
      expect(await stateOf(first)).toBe("wholesaled");
      const [shipped] = await ticketsOf(first);
      expect(shipped).toMatchObject({ status: "wholesaled", lockedBy: null });

      const context = await reader();
      await transactions.withTransaction((session) =>
        wholesale().cancel(
          {
            session,
            reader: context,
            tenantId: tenant,
            submissionId,
            actorId,
          },
          { reasonKey: "input-error", reasonNote: null },
        ),
      );
      const tickets = await ticketsOf(first);
      expect(
        tickets.every(
          (ticket) =>
            ticket.status === "unsold" &&
            ticket.unitCost === 184 &&
            ticket.orgId.equals(storeA),
        ),
      ).toBe(true);
      const book = await bookOf(first);
      expect(book).toMatchObject({ firstOpenedAt: null });
      expect(book?.ticketCounts).toMatchObject({ wholesaled: 0, stock: 100 });
      expect(await stateOf(first)).toBe("unopened");
      const voided = await eventsOf(first, "wholesale_void");
      expect(voided).toHaveLength(100);
      expect(voided[0]).toMatchObject({
        amount: 186,
        by: actorId,
        reasonKey: "input-error",
        from: { status: "wholesaled" },
        to: { status: "unsold", locationKind: "stock" },
      });
      // 已取消的不能再取消
      await expect(
        transactions.withTransaction((session) =>
          wholesale().cancel(
            {
              session,
              reader: context,
              tenantId: tenant,
              submissionId,
              actorId,
            },
            { reasonKey: null, reasonNote: null },
          ),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
    });

    it("明細的本和鎖住的本對不上 → CONFLICT,什麼都不寫", async () => {
      const bookId = await receiveBook();
      const submissionId = newObjectId();
      await lockBook(bookId, submissionId);
      await expect(
        ship(submissionId, [bookId, await receiveBook()]),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
      expect(await eventsOf(bookId, "wholesale")).toHaveLength(0);
    });

    it("#15:拆過又收回的本不是未拆(批售單的「未拆」判斷)", async () => {
      const bookId = await receiveBook();
      const ticket = firstOf(await ticketsOf(bookId));
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
          {
            ticketId: ticket._id,
            expectedVersion: 1,
            type: TICKET_EVENT_TYPE.open,
            patch: {
              location: { kind: "counter", cashPointId: newObjectId() },
            },
          },
          {
            ticketId: ticket._id,
            expectedVersion: 2,
            type: TICKET_EVENT_TYPE.recall,
            patch: { location: { kind: "stock", cashPointId: null } },
          },
        ]),
      );
      expect(await stateOf(bookId)).toBe("in_stock");
    });

    it("#17:迄號 101(待標註 1)→ 101 張都改已批售,總張數 100、這家店持有 0", async () => {
      const bookId = await receiveBook({ lastTicketNo: 101 });
      const submissionId = newObjectId();
      await lockBook(bookId, submissionId);
      await ship(submissionId, [bookId]);
      expect(await bookOf(bookId)).toMatchObject({
        ticketCounts: { wholesaled: 101 },
      });
      expect(
        await booksService.statsOf(storeOperator(storeA), bookId),
      ).toMatchObject({
        state: "wholesaled",
        totalCount: 100,
        remainingCount: 0,
        holdings: [],
      });
    });

    it("#21:批售中與已批售的本不列進盤點", async () => {
      const locked = await receiveBook();
      const shipped = await receiveBook();
      const free = await receiveBook();
      await lockBook(locked, newObjectId());
      const submissionId = newObjectId();
      await lockBook(shipped, submissionId);
      await ship(submissionId, [shipped]);
      const { unopened, stock } = await api.app
        .get(StocktakeFacts, { strict: false })
        .stockBooksOf(storeOperator(storeA), storeA);
      const listed = new Set([...unopened.keys(), ...stock.keys()]);
      expect(listed.has(String(free))).toBe(true);
      expect(listed.has(String(locked))).toBe(false);
      expect(listed.has(String(shipped))).toBe(false);
    });
  });

  describe("未對號與帶著的售出事件(張數店規格 5.1–5.3)", () => {
    interface CountRow {
      _id: Types.ObjectId;
      status: string;
      unmatched: boolean;
      saleEventId: string | null;
      soldBy: Types.ObjectId | null;
      soldSource: string | null;
      version: number;
    }

    async function countRow(id: Types.ObjectId): Promise<CountRow | null> {
      return api.connection
        .collection<CountRow>("lottery_tickets")
        .findOne({ _id: id });
    }

    async function bookCounts(
      bookId: Types.ObjectId,
    ): Promise<Record<string, number> | undefined> {
      const book = await api.connection
        .collection<{ ticketCounts: Record<string, number> }>("lottery_books")
        .findOne({ _id: bookId });
      return book?.ticketCounts;
    }

    it("依張數賣 → 已售·未對號;事件快照記未對號;本多算已售·未對號", async () => {
      const bookId = await receiveBook();
      const [first, second] = await ticketsOf(bookId);
      if (!first || !second) {
        throw new Error("沒有張");
      }
      const [firstSale, secondSale] = await transactions.withTransaction(
        (session) =>
          ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
            countSaleOf(first),
            countSaleOf(second),
          ]),
      );
      // 每張帶著自己這筆售出事件(值各不同,一次 bulkUpdateByIds 寫)
      expect(await countRow(first._id)).toMatchObject({
        status: "sold",
        unmatched: true,
        saleEventId: firstSale?.eventId,
        soldSource: "count",
      });
      const secondRow = await countRow(second._id);
      expect(secondRow?.saleEventId).toBe(secondSale?.eventId);
      const event = await api.connection
        .collection<{
          from: { unmatched: boolean };
          to: { unmatched: boolean };
        }>("lottery_ticket_events")
        .findOne({ ticketId: first._id, type: TICKET_EVENT_TYPE.sale });
      expect(event).toMatchObject({
        from: { unmatched: false },
        to: { unmatched: true },
      });
      expect(await bookCounts(bookId)).toMatchObject({
        stock: 98,
        sold: 2,
        unmatchedSold: 2,
        unmatchedInvestigating: 0,
      });
    });

    it("對號:兩張互換狀態,售出資訊與帶著的售出事件跟著換;已售·未對號張數不變", async () => {
      const bookId = await receiveBook();
      const [sold, partner] = await ticketsOf(bookId);
      if (!sold || !partner) {
        throw new Error("沒有張");
      }
      const seller = storeOperator(storeA);
      const [sale] = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(seller), [countSaleOf(sold)]),
      );
      const before = await countRow(sold._id);
      if (!sale || !before) {
        throw new Error("沒賣出");
      }
      expect(before.saleEventId).toBe(sale.eventId);
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
          {
            ticketId: sold._id,
            expectedVersion: before.version,
            type: TICKET_EVENT_TYPE.match,
            refType: "ticket_match",
            refId: partner._id,
            patch: { status: TICKET_STATUS.unsold, sold: null },
          },
          {
            ticketId: partner._id,
            expectedVersion: partner.version,
            type: TICKET_EVENT_TYPE.match,
            refType: "ticket_match",
            refId: sold._id,
            patch: {
              status: TICKET_STATUS.sold,
              sold: { at: new Date(), source: "count", by: before.soldBy },
              unmatched: true,
              saleEventId: before.saleEventId,
            },
          },
        ]),
      );
      expect(await countRow(sold._id)).toMatchObject({
        status: "unsold",
        unmatched: false,
        saleEventId: null,
        soldSource: null,
      });
      expect(await countRow(partner._id)).toMatchObject({
        status: "sold",
        unmatched: true,
        saleEventId: sale.eventId,
        soldBy: seller.actorId,
        soldSource: "count",
      });
      expect(await bookCounts(bookId)).toMatchObject({
        sold: 1,
        unmatchedSold: 1,
      });
    });

    it("撤銷依張數售出 → 改回未售,帳本自動清掉未對號與帶著的售出事件", async () => {
      const bookId = await receiveBook();
      const ticket = await firstTicket(bookId);
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
          countSaleOf(ticket),
        ]),
      );
      const sold = await countRow(ticket._id);
      if (!sold) {
        throw new Error("沒賣出");
      }
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(storeOperator(storeA)), [
          {
            ticketId: ticket._id,
            expectedVersion: sold.version,
            type: TICKET_EVENT_TYPE.saleUndo,
            amount: 200,
            cashEffect: "decrease",
            patch: { status: TICKET_STATUS.unsold, sold: null },
          },
        ]),
      );
      expect(await countRow(ticket._id)).toMatchObject({
        status: "unsold",
        unmatched: false,
        saleEventId: null,
      });
      expect(await bookCounts(bookId)).toMatchObject({
        stock: 100,
        sold: 0,
        unmatchedSold: 0,
      });
    });
  });

  describe("整批寫的邊界(TX-06)", () => {
    it("同一批重複同一張:同內容 → 第二筆是重送(applied: false);內容不同 → CONFLICT、整批回復", async () => {
      const ticket = await firstTicket(await receiveBook());
      const clerk = storeOperator(storeA);
      const same = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(clerk), [
          saleOf(ticket),
          saleOf(ticket),
        ]),
      );
      expect(same.map((result) => [result.version, result.applied])).toEqual([
        [2, true],
        [2, false],
      ]);
      expect(await eventCount(ticket._id)).toBe(2);

      const other = await firstTicket(await receiveBook());
      const extensions = await extensionsOf(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, own(clerk), [
            saleOf(other),
            saleOf(other, { amount: 300 }),
          ]),
        ),
      );
      expect(extensions).toMatchObject({
        code: "CONFLICT",
        ticketIds: [String(other._id)],
      });
      expect(await ticketById(other._id)).toMatchObject({
        status: "unsold",
        version: 1,
      });
      expect(await eventCount(other._id)).toBe(1);
    });

    it("同一組裡一張不符條件(版本對、但被鎖住)→ CONFLICT 只列那一張;其他張沒寫入、沒有事件(交易回復)", async () => {
      const bookId = await receiveBook();
      const all = await ticketsOf(bookId);
      const tickets = all.slice(0, 5);
      const locked = tickets[2];
      if (!locked) {
        throw new Error("沒有第 3 張");
      }
      // 版本不變、直接鎖住:讀取時版本對得上,要到條件更新(沒被鎖定)才不符
      await api.connection
        .collection("lottery_tickets")
        .updateOne(
          { _id: locked._id },
          { $set: { lockedBy: { refType: "transfer", refId: newObjectId() } } },
        );
      const extensions = await extensionsOf(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(
            session,
            own(storeOperator(storeA)),
            tickets.map((ticket) => saleOf(ticket)),
          ),
        ),
      );
      expect(extensions).toMatchObject({
        code: "CONFLICT",
        reason: "TICKET_ALREADY_PROCESSED",
        ticketIds: [String(locked._id)],
      });
      for (const ticket of tickets) {
        expect(await ticketById(ticket._id)).toMatchObject({
          status: "unsold",
          version: 1,
        });
        expect(await eventCount(ticket._id)).toBe(1);
      }
    });

    it("換店與不換店混在同一批:要換的換店(一筆搬家稽核)、不換的只改欄位;結果照輸入順序", async () => {
      const bookId = await receiveBook();
      const [moving, staying] = await ticketsOf(bookId);
      if (!moving || !staying) {
        throw new Error("沒有張");
      }
      const actor = newObjectId();
      const cashPointId = newObjectId();
      const results = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(
          session,
          { operator: null, crossStoreTenantId: tenant, systemActorId: actor },
          [
            {
              ticketId: staying._id,
              expectedVersion: staying.version,
              type: TICKET_EVENT_TYPE.open,
              patch: {
                location: { kind: TICKET_LOCATION_KIND.counter, cashPointId },
              },
            },
            {
              ticketId: moving._id,
              expectedVersion: moving.version,
              type: TICKET_EVENT_TYPE.transferIn,
              patch: {
                orgId: storeB,
                location: {
                  kind: TICKET_LOCATION_KIND.stock,
                  cashPointId: null,
                },
              },
            },
          ],
        ),
      );
      expect(results.map((result) => result.ticketId)).toEqual([
        String(staying._id),
        String(moving._id),
      ]);
      expect(results.every((result) => result.applied)).toBe(true);
      expect(await ticketById(moving._id)).toMatchObject({
        orgId: storeB,
        version: 2,
      });
      expect(await ticketById(staying._id)).toMatchObject({
        orgId: storeA,
        version: 2,
        location: { kind: "counter", cashPointId },
      });
      const audits = await api.connection
        .collection<{ after: { ids: string[] } }>("audit_logs")
        .find({
          action: "data.reassign-org",
          targetType: "lottery_tickets",
          actorId: actor,
        })
        .toArray();
      expect(audits.map((audit) => audit.after.ids)).toEqual([
        [String(moving._id)],
      ]);
    });

    it("重送一半:已寫過的回 applied: false、沒寫過的照寫;不重複寫事件", async () => {
      const bookId = await receiveBook();
      const [done, fresh] = await ticketsOf(bookId);
      if (!done || !fresh) {
        throw new Error("沒有張");
      }
      const clerk = storeOperator(storeA);
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(clerk), [saleOf(done)]),
      );
      const results = await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, own(clerk), [
          saleOf(done),
          saleOf(fresh),
        ]),
      );
      expect(
        results.map((result) => [result.ticketId, result.applied]),
      ).toEqual([
        [String(done._id), false],
        [String(fresh._id), true],
      ]);
      expect(await eventCount(done._id)).toBe(2);
      expect(await eventCount(fresh._id)).toBe(2);
      expect(await ticketById(fresh._id)).toMatchObject({
        status: "sold",
        version: 2,
      });
    });

    it("整本要跟著搬、但那本搬不了(已刪除)→ CONFLICT(bookIds),整筆回復、張也不搬", async () => {
      const bookId = await receiveBook();
      await api.connection
        .collection("lottery_books")
        .updateOne({ _id: bookId }, { $set: { deletedAt: new Date() } });
      const tickets = await ticketsOf(bookId);
      const extensions = await extensionsOf(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(
            session,
            { operator: storeOperator(storeB), crossStoreTenantId: tenant },
            tickets.map((ticket) => ({
              ticketId: ticket._id,
              expectedVersion: ticket.version,
              type: TICKET_EVENT_TYPE.transferIn,
              patch: {
                orgId: storeB,
                location: {
                  kind: TICKET_LOCATION_KIND.stock,
                  cashPointId: null,
                },
              },
            })),
          ),
        ),
      );
      expect(extensions).toMatchObject({
        code: "CONFLICT",
        bookIds: [String(bookId)],
      });
      const after = await ticketsOf(bookId);
      expect(after.every((ticket) => ticket.orgId.equals(storeA))).toBe(true);
      expect(after.every((ticket) => ticket.version === 1)).toBe(true);
    });
  });

  describe("換店與可見範圍", () => {
    it("調入以搬家入口換店(寫稽核);持有分店跟著改;整本都過去 → 本也搬過去", async () => {
      const bookId = await receiveBook();
      await transfer(bookId, 30);
      const tickets = await ticketsOf(bookId);
      expect(
        tickets.filter((ticket) => ticket.orgId.equals(storeB)),
      ).toHaveLength(30);
      // 批次搬家:一批一筆稽核,列出搬了哪幾張
      const audits = await api.connection
        .collection<{ after: { ids: string[]; count: number } }>("audit_logs")
        .find({ action: "data.reassign-org", targetType: "lottery_tickets" })
        .toArray();
      expect(audits.map((audit) => audit.after.count)).toContain(30);
      expect(
        audits
          .find((audit) => audit.after.count === 30)
          ?.after.ids.toSorted(byText),
      ).toEqual(
        tickets
          .filter((ticket) => ticket.orgId.equals(storeB))
          .map((ticket) => String(ticket._id))
          .toSorted(byText),
      );
      const book = await api.connection
        .collection<{ holderOrgIds: Types.ObjectId[]; orgId: Types.ObjectId }>(
          "lottery_books",
        )
        .findOne({ _id: bookId });
      expect(book?.holderOrgIds.map(String).toSorted(byText)).toEqual(
        [String(storeA), String(storeB)].toSorted(byText),
      );
      expect(String(book?.orgId)).toBe(String(storeA));

      // 甲二店:持有幾張就讀得到那一本(讀取放行),張只看得到自己店的
      const clerkB = storeOperator(storeB);
      await expect(booksService.statsOf(clerkB, bookId)).resolves.toMatchObject(
        { remainingCount: 100 },
      );
      const tickets2 = api.app.get(LotteryTicketsRepository);
      expect(await tickets2.count(clerkB, { bookId })).toBe(30);
      // 甲三店:沒有持有 → 讀不到
      await expect(
        booksService.statsOf(storeOperator(storeC), bookId),
      ).rejects.toMatchObject({ extensions: { code: "NOT_FOUND" } });

      // 剩下 70 張也調過去 → 本跟著搬到甲二店
      await transfer(bookId, 100);
      const moved = await api.connection
        .collection<{ holderOrgIds: Types.ObjectId[]; orgId: Types.ObjectId }>(
          "lottery_books",
        )
        .findOne({ _id: bookId });
      expect(String(moved?.orgId)).toBe(String(storeB));
      expect(moved?.holderOrgIds.map(String)).toEqual([String(storeB)]);
    });

    it("跨店寫入只能把張移進自己看得到的店:賣掉別店的張、移到看不到的店 → FORBIDDEN", async () => {
      const ticket = await firstTicket(await receiveBook());
      const crossB = {
        operator: storeOperator(storeB),
        crossStoreTenantId: tenant,
      };
      // 甲二店的人跨店把甲一店的張賣掉
      await expect(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, crossB, [saleOf(ticket)]),
        ),
      ).rejects.toMatchObject({
        extensions: {
          code: "FORBIDDEN",
          reason: "CROSS_STORE_NOT_ALLOWED",
          ticketIds: [String(ticket._id)],
        },
      });
      // 甲二店的人跨店把甲一店的張移到甲三店(他看不到的店)
      await expect(
        transactions.withTransaction((session) =>
          ledger.applyTicketEvents(session, crossB, [
            {
              ticketId: ticket._id,
              expectedVersion: ticket.version,
              type: TICKET_EVENT_TYPE.recover,
              patch: { orgId: storeC },
            },
          ]),
        ),
      ).rejects.toMatchObject({ extensions: { code: "FORBIDDEN" } });
      expect(await ticketById(ticket._id)).toMatchObject({
        status: "unsold",
        version: 1,
      });
      // 移進自己看得到的店(尋回到刷到的甲二店)可以
      await transactions.withTransaction((session) =>
        ledger.applyTicketEvents(session, crossB, [
          {
            ticketId: ticket._id,
            expectedVersion: ticket.version,
            type: TICKET_EVENT_TYPE.recover,
            patch: { orgId: storeB },
          },
        ]),
      );
      const moved = await ticketById(ticket._id);
      expect(String(moved?.orgId)).toBe(String(storeB));
    });

    it("鎖定只照操作者自己的範圍:別店的人鎖不到這張", async () => {
      const ticket = await firstTicket(await receiveBook());
      await expect(
        transactions.withTransaction((session) =>
          ledger.lockTickets(session, storeOperator(storeB), [ticket._id], {
            refType: "transfer",
            refId: newObjectId(),
          }),
        ),
      ).rejects.toMatchObject({ extensions: { code: "CONFLICT" } });
      expect(await ticketById(ticket._id)).toMatchObject({
        lockedBy: null,
        version: 1,
      });
    });

    it("點收分店的租戶要和當前組織的租戶相同;本編號只在同一個租戶內唯一", async () => {
      const person = twoTenantPerson();
      // 當前組織在租戶甲,點收到乙一店(看得到,但在租戶乙)→ 擋下
      const extensions = await extensionsOf(
        transactions.withTransaction((session) =>
          booksService.createBook(session, person, {
            orgId: storeB1,
            gameId: gameOfTenantB,
            bookNo: "880001",
            lastTicketNo: 100,
            rate: 92,
            cost: 18_400,
          }),
        ),
      );
      expect(extensions).toMatchObject({
        code: "VALIDATION_FAILED",
        fields: ["orgId"],
        reason: "STORE_OUTSIDE_TENANT",
      });
      // 兩個租戶各自點收同一個本號(同代號遊戲)→ 都可以
      for (const [orgId, game] of [
        [storeA, gameId],
        [storeB1, gameOfTenantB],
      ] as const) {
        await transactions.withTransaction((session) =>
          booksService.createBook(session, storeOperator(orgId), {
            orgId,
            gameId: game,
            bookNo: "880002",
            lastTicketNo: 100,
            rate: 92,
            cost: 18_400,
          }),
        );
      }
      expect(
        await api.connection
          .collection("lottery_books")
          .countDocuments({ bookKey: "5164-0880002" }),
      ).toBe(2);
    });

    it("中間層(北區)的人看得到底下兩家店的本與張,看不到不在北區的店", async () => {
      const bookA = await receiveBook();
      const bookC = await receiveBook({ orgId: storeC });
      const manager = regionManager();
      const books = api.app.get(LotteryBooksRepository);
      const tickets = api.app.get(LotteryTicketsRepository);
      expect(await books.findById(manager, bookA)).not.toBeNull();
      expect(await tickets.count(manager, { bookId: bookA })).toBe(100);
      expect(await books.findById(manager, bookC)).toBeNull();
      expect(await tickets.count(manager, { bookId: bookC })).toBe(0);
      // 總部看得到全部
      expect(await books.findById(headquarters(), bookC)).not.toBeNull();
    });

    it("同時屬於兩個租戶的人:只看得到自己所屬分店的本;預計要給本數只算當前組織的租戶", async () => {
      const bookA = await receiveBook();
      const bookB1 = await receiveBook({ orgId: storeB1, game: gameOfTenantB });
      const bookB2 = await receiveBook({ orgId: storeB2, game: gameOfTenantB });
      const person = twoTenantPerson();
      const books = api.app.get(LotteryBooksRepository);
      expect(await books.findById(person, bookA)).not.toBeNull();
      expect(await books.findById(person, bookB1)).not.toBeNull();
      expect(await books.findById(person, bookB2)).toBeNull();
      // 當前組織在租戶甲:不能拿租戶乙的分店去算
      await expect(
        allocations.allocationStatus(person, storeB1, gameOfTenantB),
      ).rejects.toMatchObject({ extensions: { code: "NOT_FOUND" } });
    });
  });

  describe("預計要給本數(規格 7.6)", () => {
    let gameOfAllocation: Types.ObjectId;

    beforeAll(async () => {
      // 另一款遊戲,不受上面幾個測試點收的本影響
      gameOfAllocation = await insertGame(tenant, "5170");
    });

    it("進 2 本、調出 30 張 → 1 本 +70 張;收貨店 +30 張", async () => {
      await receiveBook({ game: gameOfAllocation });
      const secondBook = await receiveBook({ game: gameOfAllocation });
      await transfer(secondBook, 30);
      await expect(
        allocations.allocationStatus(
          storeOperator(storeA),
          storeA,
          gameOfAllocation,
        ),
      ).resolves.toMatchObject({ givenBooks: 1, givenExtraTickets: 70 });
      // 調貨的出貨店也算得出收貨店的已給
      await expect(
        allocations.allocationStatus(
          storeOperator(storeA),
          storeB,
          gameOfAllocation,
        ),
      ).resolves.toMatchObject({
        givenBooks: 0,
        givenExtraTickets: 30,
        plannedBooks: null,
      });
    });

    it("設定預計要給本數寫 audit_log,已給一起回", async () => {
      const operator = headquarters();
      await allocations.setAllocation(operator, {
        orgId: storeA,
        gameId: gameOfAllocation,
        plannedBooks: 3,
        note: "週年慶",
      });
      await allocations.setAllocation(operator, {
        orgId: storeA,
        gameId: gameOfAllocation,
        plannedBooks: 4,
      });
      expect(
        await api.connection
          .collection("lottery_allocations")
          .countDocuments({ orgId: storeA, gameId: gameOfAllocation }),
      ).toBe(1);
      expect(
        await api.connection
          .collection("audit_logs")
          .countDocuments({ action: "lottery-allocation.edit" }),
      ).toBe(2);
      await expect(
        allocations.allocationStatus(operator, storeA, gameOfAllocation),
      ).resolves.toMatchObject({ plannedBooks: 4, note: null, givenBooks: 1 });
      await expect(
        allocations.setAllocation(operator, {
          orgId: storeA,
          gameId: gameOfAllocation,
          plannedBooks: -1,
        }),
      ).rejects.toMatchObject({ extensions: { code: "VALIDATION_FAILED" } });
    });
  });
});
