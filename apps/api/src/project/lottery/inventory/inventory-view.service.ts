import { Injectable } from "@nestjs/common";
import { Types } from "mongoose";

import { COLLATION_LOCALE } from "@repo/domain/collation";
import type { LocalDate } from "@repo/domain/form";
import {
  INVENTORY_BOOK_FILTER_STATES,
  INVENTORY_PERMISSIONS,
  type InventoryBookFilterState,
  STOCK_ENTRY_EVENT_TYPES,
  type SaleEligibility,
  TICKET_EVENT_TYPE,
  TICKET_LOCATION_KIND,
  TICKET_STATUS,
  type TicketEventType,
  WHOLESALE_REF_TYPE,
  bookDisplayStateOf,
  discontinuedFilterOf,
  discontinuedStateOf,
  earliestStockedAt,
  holdingsOf,
  holdingsWithoutPendingSkips,
  isAbsentTicketStatus,
  isExpiryFilterState,
  isMatchingCountMode,
  isOpeningSold,
  isSaleEligibility,
  normalizeBookNo,
  remainingOfCounts,
  requiredSkipCountOf,
  saleEligibilityOf,
  totalOfCounts,
} from "@repo/domain/project/lottery";
import { GAME_STATUS } from "@repo/domain/project/lottery-master-data";

import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { tenantTimezoneOf } from "../../../database/tenant-timezone";
import { LotteryRelationshipsRepository } from "../../database/lottery-dealers/lottery-dealers.repository";
import { LotteryGamesRepository } from "../../database/lottery-games/lottery-games.repository";
import {
  BOOK_SOURCES,
  type BookSource,
} from "../../database/lottery-inventory/lottery-book.schema";
import {
  type LotteryBookDocument,
  LotteryBooksRepository,
  type LotteryTicketDocument,
  type LotteryTicketEventDocument,
  LotteryTicketEventsRepository,
  LotteryTicketsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import type { TicketStateSnapshot } from "../../database/lottery-inventory/lottery-ticket-event.schema";
import { LotteryPurchaseReceiptsRepository } from "../../database/lottery-purchases/lottery-purchase-receipts.repository";
import { LotteryShiftsRepository } from "../../database/lottery-store/lottery-shifts.repository";
import { parseId } from "../accounts/accounts-util";
import { daysSince, localDayOf } from "../dealers/dealer-dates";
import { coSellersOfStores } from "../dealers/sale-eligibility";
import { tenantOfOperator } from "../master-data-tenant";
import { StoreCountModeService } from "../settings/store-count-mode.service";
import { countsOfBook, pendingSkipCountOfBook } from "../tickets/books.service";
import { notFoundError, validationError } from "../tickets/inventory-error";
import { bookStateConditionsOf } from "./book-state-filter";
import {
  INVENTORY_BOOKS_MAX_PAGE_SIZE,
  INVENTORY_BOOKS_PAGE_SIZE,
  type LotteryInventoryBooksInput,
  type LotteryTicketLookupInput,
} from "./dto/lottery-inventory.input";
import { InventoryAccess } from "./inventory-access";
import { InventoryNames, type WholesaleDocument } from "./inventory-names";
import type {
  LotteryInventoryBookDetailModel,
  LotteryInventoryBookModel,
  LotteryInventoryBooksPayload,
  LotteryInventoryCostModel,
  LotteryInventoryEventModel,
  LotteryInventoryLocationModel,
  LotteryInventoryMatchPartnerModel,
  LotteryInventoryPlaceModel,
  LotteryInventoryRefModel,
  LotteryInventorySourceModel,
  LotteryInventoryTicketModel,
  LotteryInvestigationRowModel,
  LotteryInvestigationsPayload,
  LotteryTicketLookupItemModel,
} from "./models/lottery-inventory.model";

type BookRecord = Persisted<LotteryBookDocument>;
type TicketRecord = Persisted<LotteryTicketDocument>;
type EventRecord = Persisted<LotteryTicketEventDocument>;

/** 售出(撤銷要找的原售出):刷條碼 / 手動 / 快速銷售、盤點補登。 */
const SALE_EVENT_TYPES: ReadonlySet<string> = new Set([
  TICKET_EVENT_TYPE.sale,
  TICKET_EVENT_TYPE.saleStocktake,
]);

/** 待查 / 遺失。 */
const MISSING_STATUSES = [TICKET_STATUS.investigating, TICKET_STATUS.lost];

/** 來源事件:進貨、調入、批售。 */
const SOURCE_EVENT_TYPES: ReadonlySet<TicketEventType> = new Set([
  TICKET_EVENT_TYPE.purchase,
  TICKET_EVENT_TYPE.transferIn,
  TICKET_EVENT_TYPE.wholesale,
]);

/** 批售、取消批售:時間軸的「位置」要寫買方(批售客戶)。 */
const WHOLESALE_EVENT_TYPES: ReadonlySet<string> = new Set([
  TICKET_EVENT_TYPE.wholesale,
  TICKET_EVENT_TYPE.wholesaleVoid,
]);

const ref = (
  id: Types.ObjectId | null | undefined,
  names: ReadonlyMap<string, string>,
): LotteryInventoryRefModel | null =>
  id == null ? null : { id: String(id), name: names.get(String(id)) ?? "" };

const mustRef = (
  id: Types.ObjectId,
  names: ReadonlyMap<string, string>,
): LotteryInventoryRefModel => ({
  id: String(id),
  name: names.get(String(id)) ?? "",
});

const isFilterState = (value: string): value is InventoryBookFilterState =>
  (INVENTORY_BOOK_FILTER_STATES as readonly string[]).includes(value);

const byTicketNo = (a: string, b: string): number =>
  a.localeCompare(b, COLLATION_LOCALE);

/** 已出貨的批售單現在的狀態:有取消批售事件 = 已作廢。 */
const shippedStateOf = (
  voided: ReadonlySet<string>,
  refId: Types.ObjectId | null,
): string => (voided.has(String(refId)) ? "voided" : "shipped");

/** 時間軸合併同一列用的地方 key。 */
const placeKey = (place: TicketStateSnapshot | null): string =>
  place === null
    ? "-"
    : `${String(place.orgId)}|${place.locationKind}|${String(place.cashPointId)}`;

/** 名稱對照(一次查完)。 */
interface Names {
  orgs: ReadonlyMap<string, string>;
  users: ReadonlyMap<string, string>;
  cashPoints: ReadonlyMap<string, string>;
  serials: ReadonlyMap<string, string>;
  /** 批售單 → 批售客戶、作廢原因 */
  wholesales: ReadonlyMap<string, WholesaleDocument>;
}

/**
 * 庫存管理的讀取(專案規格 7.3、7.4;正本 `docs/modules/project/inventory.md`):
 * 庫存分頁、本的詳情、查刮刮樂、待查·遺失分頁。讀取看模組有沒有綁(`InventoryAccess.assertModule`)。
 *
 * - **本**照操作者自己的範圍讀(讀取放行:所在分店或持有任何一張的分店看得到,資料共用 `holderOrgIds`)
 * - 讀得到本,就以租戶邊界上下文讀這本全部的張與事件(格子、時間軸要看整本;反查)
 */
/** 來源篩選(期初建檔規格 5.3);不給 = 全部。舊資料沒有來源欄位 = 進貨。 */
/** 本的來源;舊資料沒有 source 欄位 = 批購(同 `sourceFilterOf` 的 `$ne: "opening"`)。沒有本 → null。 */
function bookSourceOf(
  book: { source?: string | null } | null | undefined,
): BookSource | null {
  if (book == null) {
    return null;
  }
  return book.source === "opening" ? "opening" : "purchase";
}

function sourceFilterOf(
  source: string | null | undefined,
): Record<string, unknown> {
  if (source == null) {
    return {};
  }
  if (!(BOOK_SOURCES as readonly string[]).includes(source)) {
    throw validationError("來源不合", ["source"]);
  }
  return { source: source === "purchase" ? { $ne: "opening" } : source };
}

/**
 * 遊戲依停售日的名次(庫存分頁排序;M-6):停售日由近到遠,同一停售日同一名次,沒有停售日的排最後(L2)。
 * 回傳遊戲 id 與名次兩個平行陣列(給 `$indexOfArray` / `$arrayElemAt`),以及不在清單裡的遊戲的名次。
 */
export function gameRanksOf(
  games: readonly { _id: Types.ObjectId; discontinuedAt?: Date | null }[],
): { ids: Types.ObjectId[]; ranks: number[]; last: number } {
  const times = [
    ...new Set(
      games.flatMap((game) =>
        game.discontinuedAt instanceof Date
          ? [game.discontinuedAt.getTime()]
          : [],
      ),
    ),
  ].toSorted((a, b) => a - b);
  const rankOf = new Map(times.map((time, index) => [time, index]));
  const last = times.length;
  return {
    ids: games.map((game) => game._id),
    ranks: games.map((game) =>
      game.discontinuedAt instanceof Date
        ? (rankOf.get(game.discontinuedAt.getTime()) ?? last)
        : last,
    ),
    last,
  };
}

/** 有未售的張(售完的本合格欄「—」,不進合格銷售篩選;E2)。 */
const HAS_UNSOLD: Record<string, unknown> = {
  $or: [
    { "ticketCounts.stock": { $gt: 0 } },
    { "ticketCounts.counter": { $gt: 0 } },
    { "ticketCounts.inTransit": { $gt: 0 } },
  ],
};

/**
 * 合格銷售篩選 → 本的資料庫條件(要 `$and`)。範圍內任何一家持有的店符合就列(E3);持有以 `holderOrgIds` 判斷。
 * 合格 = 持有店對應乙類的共同銷售人含批購甲類;不合格 = 有批購甲類但不在其中;不確定 = 沒有批購甲類,或持有店沒有對應乙類。
 */
export function saleEligibilityConditionsOf(
  eligibility: SaleEligibility,
  scope: readonly Types.ObjectId[],
  coSellers: ReadonlyMap<string, ReadonlySet<string>>,
): Record<string, unknown>[] {
  const mapped = scope.filter((id) => coSellers.has(String(id)));
  const unmapped = scope.filter((id) => !coSellers.has(String(id)));
  const dealersOf = (id: Types.ObjectId): Types.ObjectId[] =>
    [...(coSellers.get(String(id)) ?? [])].map(
      (dealerId) => new Types.ObjectId(dealerId),
    );
  let any: Record<string, unknown>[];
  switch (eligibility) {
    case "qualified": {
      any = mapped.map((id) => ({
        holderOrgIds: id,
        purchaseDealerId: { $in: dealersOf(id) },
      }));
      break;
    }
    case "unqualified": {
      any = mapped.map((id) => ({
        holderOrgIds: id,
        purchaseDealerId: { $nin: [...dealersOf(id), null] },
      }));
      break;
    }
    case "unknown": {
      any = [
        { purchaseDealerId: null, holderOrgIds: { $in: [...scope] } },
        ...(unmapped.length === 0 ? [] : [{ holderOrgIds: { $in: unmapped } }]),
      ];
      break;
    }
  }
  return any.length === 0 ? [{ _id: { $in: [] } }] : [HAS_UNSOLD, { $or: any }];
}

@Injectable()
export class InventoryViewService {
  constructor(
    private readonly books: LotteryBooksRepository,
    private readonly tickets: LotteryTicketsRepository,
    private readonly events: LotteryTicketEventsRepository,
    private readonly shifts: LotteryShiftsRepository,
    private readonly games: LotteryGamesRepository,
    private readonly orgs: OrgsRepository,
    private readonly names: InventoryNames,
    private readonly access: InventoryAccess,
    private readonly countModes: StoreCountModeService,
    private readonly receipts: LotteryPurchaseReceiptsRepository,
    private readonly relationships: LotteryRelationshipsRepository,
  ) {}

  // ---- 庫存分頁 ----

  async listBooks(
    operator: OperatorContext,
    input: LotteryInventoryBooksInput,
  ): Promise<LotteryInventoryBooksPayload> {
    await this.access.assertModule(operator);
    const filter: Record<string, unknown> = { status: "normal" };
    const tenantId = tenantOfOperator(operator)?.tenantId ?? null;
    const orgId = parseId(input.orgId);
    // 範圍內的組織(合格銷售篩選要逐店判斷):選了組織 = 它與下層;沒選 = 看得到的全部
    let scope: Types.ObjectId[] | null = null;
    if (input.orgId != null) {
      if (orgId === null || !isOrgVisible(operator, orgId)) {
        throw notFoundError("分店不存在");
      }
      const tenantOrgs = await this.names.tenantOrgs(operator);
      const subtree = tenantOrgs
        .filter(
          (org) =>
            org.id.equals(orgId) ||
            org.ancestors.some((ancestor) => ancestor.equals(orgId)),
        )
        .map((org) => org.id);
      scope = subtree.length === 0 ? [orgId] : subtree;
      filter.holderOrgIds = { $in: scope };
    }
    const gameId = parseId(input.gameId);
    if (input.gameId != null) {
      filter.gameId = gameId;
    }
    const purchased = {
      ...(input.purchasedFrom == null ? {} : { $gte: input.purchasedFrom }),
      ...(input.purchasedTo == null ? {} : { $lt: input.purchasedTo }),
    };
    if (Object.keys(purchased).length > 0) {
      filter.purchasedAt = purchased;
    }
    Object.assign(filter, sourceFilterOf(input.source));
    const bookNo = input.bookNo?.trim() ?? "";
    if (bookNo !== "") {
      // 6 位補 0 後完整比對;其他長度當部分比對(只收數字)
      const normalized = normalizeBookNo(bookNo);
      filter.bookNo = normalized ?? {
        $regex: bookNo.replaceAll(/\D/g, "") || "^$",
      };
    }
    // 狀態以本上的張數欄位在資料庫篩(和 `bookDisplayStateOf` 同一套判斷),篩完再分頁
    const state = input.state ?? "";
    const conditions =
      state !== "" && isFilterState(state)
        ? await this.stateConditionsOf(operator, state)
        : [];
    if (isExpiryFilterState(input.discontinued)) {
      // 停售日:先找符合的遊戲(只算販售中),再篩本
      const clock = await this.clockOf(operator, tenantId);
      const games = await this.games.findMany(
        operator,
        discontinuedFilterOf(
          input.discontinued,
          clock.today,
          clock.timezone,
          GAME_STATUS.onSale,
        ),
        { select: "_id" },
      );
      conditions.push({ gameId: { $in: games.map((game) => game._id) } });
    }
    if (isSaleEligibility(input.saleEligibility)) {
      const stores = scope ?? (await this.visibleOrgIdsOf(operator));
      const coSellers = await coSellersOfStores(
        this.relationships,
        this.orgs,
        operator,
        tenantId,
        stores,
      );
      conditions.push(
        ...saleEligibilityConditionsOf(
          input.saleEligibility,
          stores,
          coSellers,
        ),
      );
    }
    const where =
      conditions.length === 0 ? filter : { $and: [filter, ...conditions] };
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(
      INVENTORY_BOOKS_MAX_PAGE_SIZE,
      Math.max(1, input.pageSize ?? INVENTORY_BOOKS_PAGE_SIZE),
    );
    const [records, totalCount] = await Promise.all([
      this.pageOfBooks(operator, where, (page - 1) * pageSize, pageSize),
      this.books.count(operator, where),
    ]);
    const items = await this.toBookModels(operator, records);
    return { items, totalCount, page, pageSize };
  }

  /**
   * 庫存分頁的一頁(M-6):先把遊戲依停售日由近到遠排好(同一停售日同一名次,沒有停售日的排最後),資料庫依
   * 「這本的遊戲排第幾」排序,同一名次依批購日新到舊(沒有批購日的排最後)、本編號。不在本上存停售日、不用 migration;
   * 遊戲名次以 `$indexOfArray` 對照(資料庫不允許 `$lookup`)。
   */
  private async pageOfBooks(
    operator: OperatorContext,
    where: Record<string, unknown>,
    skip: number,
    limit: number,
  ): Promise<BookRecord[]> {
    const games = await this.games.findMany(
      operator,
      {},
      {
        select: "_id discontinuedAt",
      },
    );
    const ranks = gameRanksOf(games);
    const rows = await this.books.aggregate(operator, [
      { $match: where },
      {
        $addFields: {
          gameRank: {
            $let: {
              vars: { index: { $indexOfArray: [ranks.ids, "$gameId"] } },
              in: {
                $cond: [
                  { $lt: ["$$index", 0] },
                  ranks.last,
                  { $arrayElemAt: [ranks.ranks, "$$index"] },
                ],
              },
            },
          },
        },
      },
      { $sort: { gameRank: 1, purchasedAt: -1, bookKey: 1 } },
      { $skip: skip },
      { $limit: limit },
      { $project: { _id: 1 } },
    ]);
    const ids = rows.map((row) => row._id as Types.ObjectId);
    if (ids.length === 0) {
      return [];
    }
    const found = await this.books.findMany(operator, { _id: { $in: ids } });
    const byId = new Map(found.map((record) => [String(record._id), record]));
    return ids.flatMap((id) => {
      const record = byId.get(String(id));
      return record === undefined ? [] : [record];
    });
  }

  /** 操作者看得到的組織(沒選分店時合格銷售篩選的範圍)。 */
  private async visibleOrgIdsOf(
    operator: OperatorContext,
  ): Promise<Types.ObjectId[]> {
    const tenantOrgs = await this.names.tenantOrgs(operator);
    return tenantOrgs
      .filter((org) => isOrgVisible(operator, org.id))
      .map((org) => org.id);
  }

  /** 租戶時區與今天(停售日、已入庫天數)。 */
  private async clockOf(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
  ): Promise<{ timezone: string; today: LocalDate }> {
    const timezone = await tenantTimezoneOf(this.orgs, operator, tenantId);
    return { timezone, today: localDayOf(new Date(), timezone) };
  }

  // ---- 本的詳情 ----

  async bookDetail(
    operator: OperatorContext,
    id: string,
  ): Promise<LotteryInventoryBookDetailModel> {
    const grant = await this.access.assertModule(operator);
    const record = await this.mustBook(operator, id);
    const whole = await this.wholeBookReader(operator, record);
    const [tickets, events] = await Promise.all([
      this.tickets.findMany(whole, { bookId: record._id }),
      this.events.findMany(
        whole,
        { bookId: record._id },
        { sort: { at: -1, _id: -1 } },
      ),
    ]);
    const sortedTickets = tickets.toSorted((a, b) =>
      byTicketNo(a.ticketNo, b.ticketNo),
    );
    const [names, corrections] = await Promise.all([
      this.namesOf(operator, sortedTickets, events),
      this.correctionsOf(whole, events),
    ]);
    const [book] = await this.toBookModels(operator, [record], tickets);
    if (!book) {
      throw notFoundError("本不存在");
    }
    const usable = sortedTickets.filter(
      (ticket) => !isAbsentTicketStatus(ticket.status),
    );
    // 能不能操作某一張 = 它的所在分店在操作者的可見範圍內(別店的張只能看)
    const operable = (ticket: TicketRecord) =>
      isOrgVisible(operator, ticket.orgId);
    // 更正跳號要這本有跳號(記在哪家店都可以),和一張自己範圍內未售(張數店另可是系統預設帶入的狀態,7.10)、
    // 未鎖定、不在途的張可以改標
    const canCorrectSkips =
      sortedTickets.some((ticket) => ticket.status === TICKET_STATUS.skipped) &&
      sortedTickets.some(
        (ticket) =>
          (ticket.status === TICKET_STATUS.unsold || ticket.unmatched) &&
          ticket.lockedBy === null &&
          ticket.location.kind !== TICKET_LOCATION_KIND.inTransit &&
          operable(ticket),
      );
    const ticketNos = new Map(
      sortedTickets.map((ticket) => [String(ticket._id), ticket.ticketNo]),
    );
    const partners = await this.matchPartnersOf(whole, events, ticketNos);
    return {
      book,
      countStore: isMatchingCountMode(
        await this.countModes.modeOf(operator, record.orgId),
      ),
      tickets: sortedTickets.map((ticket) =>
        this.ticketModel(operator, ticket, names),
      ),
      locations: this.locationsOf(sortedTickets, names),
      events: this.timelineOf(
        events,
        ticketNos,
        names,
        corrections,
        record.firstOpenedAt ?? null,
        partners,
      ),
      sources: this.sourcesOf(sortedTickets, events, ticketNos, names),
      cost: grant.canShowCost
        ? await this.costOf(whole, record, sortedTickets, names)
        : null,
      investigation: this.investigationOf(usable, events, names),
      abilities: {
        canCorrectSkips:
          grant.has(INVENTORY_PERMISSIONS.markSkipped) && canCorrectSkips,
        // 拆本時沒標的待標註(只尋回幾張就上檯面…)之後在這裡補標
        canMarkSkips:
          grant.has(INVENTORY_PERMISSIONS.markSkipped) &&
          pendingSkipCountOfBook(record) > 0 &&
          sortedTickets.some(
            (ticket) =>
              ticket.status === TICKET_STATUS.unsold &&
              ticket.lockedBy === null &&
              operable(ticket),
          ),
        // 零散本的未進貨張其實不存在 → 改成跳號(M-4)
        canSkipNotPurchased:
          grant.has(INVENTORY_PERMISSIONS.markSkipped) &&
          sortedTickets.some(
            (ticket) =>
              ticket.status === TICKET_STATUS.notPurchased && operable(ticket),
          ),
        canRecover: grant.has(INVENTORY_PERMISSIONS.recover),
        canScrap: grant.has(INVENTORY_PERMISSIONS.scrap),
        bookOpened: (record.firstOpenedAt ?? null) !== null,
        canShowCost: grant.canShowCost,
        canFixOpening:
          record.source === "opening" &&
          grant.has(INVENTORY_PERMISSIONS.opening),
      },
    };
  }

  // ---- 查刮刮樂 ----

  async lookup(
    operator: OperatorContext,
    input: LotteryTicketLookupInput,
  ): Promise<LotteryTicketLookupItemModel[]> {
    await this.access.assertModule(operator);
    const bookNo = normalizeBookNo(input.bookNo);
    if (bookNo === null || !/^\d{3}$/.test(input.ticketNo)) {
      return [];
    }
    const gameCode = input.gameCode?.trim() ?? "";
    const records = await this.books.findMany(operator, {
      bookNo,
      ...(gameCode === "" ? {} : { gameCode }),
    });
    const items: LotteryTicketLookupItemModel[] = [];
    for (const record of records) {
      const whole = await this.wholeBookReader(operator, record);
      const ticket = await this.tickets.findOne(whole, {
        bookId: record._id,
        ticketNo: input.ticketNo,
      });
      if (!ticket) {
        continue;
      }
      const game = await this.games.findById(operator, record.gameId);
      const orgNames = await this.names.orgNames(operator, [
        ticket.orgId,
        ticket.responsibleOrgId,
      ]);
      items.push({
        bookId: String(record._id),
        bookNo: record.bookNo,
        gameCode: record.gameCode,
        gameName: game?.name ?? "",
        unitPrice: game?.unitPrice ?? 0,
        ticketId: String(ticket._id),
        ticketNo: ticket.ticketNo,
        status: ticket.status,
        version: ticket.version,
        org: mustRef(ticket.orgId, orgNames),
        responsibleOrg: ref(ticket.responsibleOrgId, orgNames),
      });
    }
    return items;
  }

  // ---- 待查·遺失 ----

  async investigations(
    operator: OperatorContext,
  ): Promise<LotteryInvestigationsPayload> {
    const grant = await this.access.assertModule(operator);
    // 張照可見範圍:分店的人看到自己店的;責任分店另外列在列上
    const missing = await this.tickets.findMany(operator, {
      status: { $in: MISSING_STATUSES },
    });
    if (missing.length === 0) {
      return {
        items: [],
        canRecover: grant.has(INVENTORY_PERMISSIONS.recover),
      };
    }
    // 確定的待查 / 遺失:一本 × 一種狀態一列;系統預設帶入的(未對號)另依「遊戲 × 責任分店 × 來源盤點」一列
    const certain = missing.filter((ticket) => !ticket.unmatched);
    const unmatchedIds = new Set(
      missing
        .filter((ticket) => ticket.unmatched)
        .map((ticket) => String(ticket._id)),
    );
    const bookIds = [
      ...new Set(certain.map((ticket) => String(ticket.bookId))),
    ];
    const [bookRecords, events] = await Promise.all([
      this.books.findMany(operator, {
        _id: { $in: missing.map((ticket) => ticket.bookId) },
      }),
      this.events.findMany(
        operator,
        {
          ticketId: { $in: missing.map((ticket) => ticket._id) },
          type: {
            $in: [TICKET_EVENT_TYPE.investigate, TICKET_EVENT_TYPE.lose],
          },
        },
        { sort: { at: -1, _id: -1 } },
      ),
    ]);
    const games = await this.games.findMany(operator, {
      _id: { $in: bookRecords.map((book) => book.gameId) },
    });
    const gameOf = new Map(games.map((game) => [String(game._id), game]));
    const bookOf = new Map(bookRecords.map((book) => [String(book._id), book]));
    const [names, stocktakeTypes] = await Promise.all([
      this.namesOf(operator, missing, events),
      this.names.stocktakeTypes(
        operator,
        // 未對號的列寫來源盤點的類型(只讀那幾張的待查事件的盤點單)
        events
          .filter((event) => unmatchedIds.has(String(event.ticketId)))
          .map((event) => event.refId),
      ),
    ]);
    // 天數:租戶時區的日曆天差(同經銷商的距今天數;日期只有一種做法)
    const timezone = await tenantTimezoneOf(
      this.orgs,
      operator,
      tenantOfOperator(operator)?.tenantId ?? null,
    );
    const today = localDayOf(new Date(), timezone);
    const rows: LotteryInvestigationRowModel[] = [];
    for (const bookId of bookIds) {
      const book = bookOf.get(bookId);
      // 還沒標的跳號在還沒處理的那一組(先待查、再遺失),一本只扣一次
      let pendingLeft = book === undefined ? 0 : pendingSkipCountOfBook(book);
      for (const status of MISSING_STATUSES) {
        const tickets = certain
          .filter(
            (ticket) =>
              String(ticket.bookId) === bookId && ticket.status === status,
          )
          .toSorted((a, b) => byTicketNo(a.ticketNo, b.ticketNo));
        const [first] = tickets;
        if (!first) {
          continue;
        }
        const ticketIds = new Set(tickets.map((ticket) => String(ticket._id)));
        // 待標註的跳號實體不存在,張數與成本都不算(還有待標註就扣;使用者 10/27 定案)
        const figures = withoutPendingSkipFigures(tickets, pendingLeft);
        pendingLeft -= tickets.length - figures.tickets;
        const latest = events.find((event) =>
          ticketIds.has(String(event.ticketId)),
        );
        rows.push({
          bookId,
          bookNo: book?.bookNo ?? first.bookNo,
          gameCode: book?.gameCode ?? "",
          gameName: gameOf.get(String(first.gameId))?.name ?? "",
          unitPrice: gameOf.get(String(first.gameId))?.unitPrice ?? 0,
          status,
          responsibleOrg: ref(first.responsibleOrgId, names.orgs),
          refType: latest?.refType ?? null,
          refSerialNo:
            latest?.refId == null
              ? null
              : (names.serials.get(String(latest.refId)) ?? null),
          at: latest?.at ?? null,
          days: daysSince(latest?.at ?? null, today, timezone),
          cost: grant.canShowCost ? Math.round(figures.cost) : null,
          ticketCount: figures.tickets,
          tickets: tickets.map((ticket) =>
            this.ticketModel(operator, ticket, names),
          ),
          bookSource: bookSourceOf(book),
          unmatched: false,
          sourceStocktakeType: null,
          unmatchedBooks: [],
        });
      }
    }
    rows.push(
      ...unmatchedInvestigationRowsOf(
        missing.filter((ticket) => ticket.unmatched),
        {
          events,
          bookOf,
          gameOf,
          stocktakeTypes,
          canShowCost: grant.canShowCost,
          ticketModel: (ticket) => this.ticketModel(operator, ticket, names),
          serials: names.serials,
          orgs: names.orgs,
          daysOf: (at) => daysSince(at, today, timezone),
        },
      ),
    );
    return {
      items: rows.toSorted(
        (a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0),
      ),
      canRecover: grant.has(INVENTORY_PERMISSIONS.recover),
    };
  }

  // ---- 內部 ----

  /** 狀態篩選的條件:批售中看張的鎖(本上沒有這一格),其他看本上的張數欄位。 */
  private async stateConditionsOf(
    operator: OperatorContext,
    state: InventoryBookFilterState,
  ): Promise<Record<string, unknown>[]> {
    if (state !== "wholesaling") {
      return bookStateConditionsOf(state);
    }
    const rows = await this.tickets.aggregate(operator, [
      { $match: { "lockedBy.refType": WHOLESALE_REF_TYPE } },
      { $group: { _id: "$bookId" } },
    ]);
    return [{ _id: { $in: rows.map((row) => row._id as Types.ObjectId) } }];
  }

  /** 讀得到這本(操作者自己的範圍 + 資料共用)才回;否則 `NOT_FOUND`。 */
  async mustBook(operator: OperatorContext, id: string): Promise<BookRecord> {
    const bookId = parseId(id);
    const record =
      bookId === null ? null : await this.books.findById(operator, bookId);
    if (!record?.tenantId) {
      throw notFoundError("本不存在");
    }
    return record;
  }

  /** 讀這本全部的張與事件用:這本所在租戶的邊界上下文(反查)。 */
  wholeBookReader(
    operator: OperatorContext,
    record: BookRecord,
  ): Promise<OperatorContext> {
    return tenantBoundaryContext(this.orgs, operator, record.tenantId);
  }

  private async toBookModels(
    operator: OperatorContext,
    records: readonly BookRecord[],
    knownTickets?: readonly TicketRecord[],
  ): Promise<LotteryInventoryBookModel[]> {
    if (records.length === 0) {
      return [];
    }
    const snapshotsOf = new Map<
      string,
      {
        status: TicketRecord["status"];
        locationKind: TicketRecord["location"]["kind"];
        storeOrgId: string;
      }[]
    >();
    const read =
      knownTickets ?? (await this.unsoldTicketsOfBooks(operator, records));
    const tickets = read.filter(
      (ticket) => ticket.status === TICKET_STATUS.unsold,
    );
    // 遺失·未對號(本的張數欄位沒有這一格,張數店規格 5.3):從讀到的張數
    const lostUnmatched = new Map<string, number>();
    for (const ticket of read) {
      if (ticket.status === TICKET_STATUS.lost && ticket.unmatched) {
        const key = String(ticket.bookId);
        lostUnmatched.set(key, (lostUnmatched.get(key) ?? 0) + 1);
      }
    }
    for (const ticket of tickets) {
      const key = String(ticket.bookId);
      const list = snapshotsOf.get(key) ?? [];
      list.push({
        status: ticket.status,
        locationKind: ticket.location.kind,
        storeOrgId: String(ticket.orgId),
      });
      snapshotsOf.set(key, list);
    }
    const [games, orgNames, dealerNames, userNames] = await Promise.all([
      this.games.findMany(operator, {
        _id: { $in: records.map((record) => record.gameId) },
      }),
      this.names.orgNames(operator, [
        ...records.map((record) => record.orgId),
        ...tickets.map((ticket) => ticket.orgId),
      ]),
      this.names.dealerNames(
        operator,
        records.map((record) => record.purchaseDealerId),
      ),
      this.names.userNames(
        operator,
        records.map((record) => record.openedBy),
      ),
    ]);
    const gameOf = new Map(games.map((game) => [String(game._id), game]));
    const customers = await this.wholesaleCustomersOf(operator, records);
    const tenantId = records[0]?.tenantId ?? null;
    const [clock, coSellers, stockedAt] = await Promise.all([
      this.clockOf(operator, tenantId),
      coSellersOfStores(
        this.relationships,
        this.orgs,
        operator,
        tenantId,
        [...new Set(tickets.map((ticket) => String(ticket.orgId)))].map(
          (id) => new Types.ObjectId(id),
        ),
      ),
      this.stockedAtOf(operator, tenantId, tickets),
    ]);
    return records.map((record) => {
      const snapshots = snapshotsOf.get(String(record._id)) ?? [];
      const game = gameOf.get(String(record.gameId));
      const lastTicketNo = Number(record.lastTicketNo);
      const pendingSkipCount = pendingSkipCountOfBook(record);
      const counts = countsOfBook(record);
      // 所在分店只算未售的張;待標註的跳號(拆本前還沒標的)不算持有與總張數(使用者 10/27 定案甲)
      const holdings = [
        ...holdingsWithoutPendingSkips(
          holdingsOf(snapshots),
          counts,
          pendingSkipCount,
        ),
      ]
        .map(([orgId, count]) => {
          const at = stockedAt.get(`${String(record._id)}|${orgId}`) ?? null;
          return {
            org: { id: orgId, name: orgNames.get(orgId) ?? "" },
            count,
            saleEligibility: saleEligibilityOf(
              record.purchaseDealerId == null
                ? null
                : String(record.purchaseDealerId),
              coSellers.get(orgId) ?? null,
            ),
            stockedAt: at,
            stockedDays: daysSince(at, clock.today, clock.timezone),
          };
        })
        .toSorted((a, b) => b.count - a.count);
      const discontinued = discontinuedStateOf(
        {
          onSale: game?.status === GAME_STATUS.onSale,
          discontinuedAt: game?.discontinuedAt ?? null,
        },
        clock.today,
        clock.timezone,
      );
      return {
        id: String(record._id),
        bookKey: record.bookKey,
        bookNo: record.bookNo,
        gameId: String(record.gameId),
        gameCode: record.gameCode,
        gameName: game?.name ?? "",
        unitPrice: game?.unitPrice ?? 0,
        standardTickets: record.standardTickets,
        firstTicketNo: record.firstTicketNo,
        lastTicketNo: record.lastTicketNo,
        org: mustRef(record.orgId, orgNames),
        holdings,
        remainingCount: remainingOfCounts(counts, pendingSkipCount),
        unmatchedCount:
          counts.unmatchedSold +
          counts.unmatchedInvestigating +
          (lostUnmatched.get(String(record._id)) ?? 0),
        totalCount: totalOfCounts(counts, pendingSkipCount),
        pendingSkipCount,
        notPurchasedCount: counts.notPurchased,
        requiredSkipCount: requiredSkipCountOf(
          lastTicketNo,
          record.standardTickets,
        ),
        skippedTicketNos: record.skippedTicketNos,
        state: bookDisplayStateOf({
          counts,
          firstOpenedAt: record.firstOpenedAt,
          revoked: record.status === "revoked",
        }),
        wholesaleCustomerName: customers.get(String(record._id)) ?? null,
        status: record.status,
        discontinuedAt: game?.discontinuedAt ?? null,
        discontinuedState: discontinued.state,
        daysToDiscontinued: discontinued.days,
        purchasedAt: record.purchasedAt,
        purchaseDealer: ref(record.purchaseDealerId, dealerNames),
        source: record.source,
        openingAt: record.openingAt,
        openedBy: ref(record.openedBy, userNames),
      };
    });
  }

  /**
   * 入庫時間(D1–D2、M-5):每本 × 分店,這本在這家店的未售張最早一次進到這家店的時間(`本id|分店id` → 時間)。
   * 只讀這些張的進貨、調入、期初建檔事件(走 `(ticketId, at)` 索引);調入只算分店 = 那張調貨單收貨店的。
   * 事件可能是別店寫的,以租戶邊界讀。
   */
  private async stockedAtOf(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    tickets: readonly TicketRecord[],
  ): Promise<Map<string, Date>> {
    const result = new Map<string, Date>();
    if (tickets.length === 0 || tenantId === null) {
      return result;
    }
    const reader = await tenantBoundaryContext(this.orgs, operator, tenantId);
    const events = await this.events.findMany(
      reader,
      {
        ticketId: { $in: tickets.map((ticket) => ticket._id) },
        type: { $in: [...STOCK_ENTRY_EVENT_TYPES] },
      },
      { select: "ticketId type at to refId" },
    );
    const receivers = await this.names.transferReceivers(
      operator,
      tenantId,
      events
        .filter((event) => event.type === TICKET_EVENT_TYPE.transferIn)
        .map((event) => event.refId),
    );
    const eventsOf = new Map<string, EventRecord[]>();
    for (const event of events) {
      const key = String(event.ticketId);
      eventsOf.set(key, [...(eventsOf.get(key) ?? []), event]);
    }
    for (const ticket of tickets) {
      const orgId = String(ticket.orgId);
      const at = earliestStockedAt(
        (eventsOf.get(String(ticket._id)) ?? []).map((event) => ({
          type: event.type,
          at: event.at,
          toOrgId: String(event.to.orgId),
          transferReceiverOrgId: receivers.get(String(event.refId)) ?? null,
        })),
        orgId,
      );
      const key = `${String(ticket.bookId)}|${orgId}`;
      const current = result.get(key);
      if (at !== null && (current === undefined || at < current)) {
        result.set(key, at);
      }
    }
    return result;
  }

  /** 已批售的本賣給誰:這本最近一筆批售事件的批售單(看不到批售單的不回)。 */
  private async wholesaleCustomersOf(
    operator: OperatorContext,
    records: readonly BookRecord[],
  ): Promise<Map<string, string>> {
    const wholesaled = records.filter(
      (record) => countsOfBook(record).wholesaled > 0,
    );
    if (wholesaled.length === 0) {
      return new Map();
    }
    const found = await this.events.aggregate(operator, [
      {
        $match: {
          bookId: { $in: wholesaled.map((record) => record._id) },
          type: TICKET_EVENT_TYPE.wholesale,
        },
      },
      { $sort: { at: 1 } },
      { $group: { _id: "$bookId", refId: { $last: "$refId" } } },
    ]);
    const rows = found.map((row) => ({
      bookId: String(row._id),
      refId: String(row.refId),
    }));
    const documents = await this.names.wholesaleDocuments(
      operator,
      rows.map((row) => row.refId),
    );
    return new Map(
      rows.flatMap((row) => {
        const name = documents.get(row.refId)?.customerName ?? null;
        return name === null ? [] : [[row.bookId, name] as const];
      }),
    );
  }

  /** 一批本的未售張(所在分店用;每本以它所在租戶的邊界上下文讀;同一租戶只建一次)。 */
  private async unsoldTicketsOfBooks(
    operator: OperatorContext,
    records: readonly BookRecord[],
  ): Promise<TicketRecord[]> {
    const byTenant = new Map<string, BookRecord[]>();
    for (const record of records) {
      const key = String(record.tenantId);
      byTenant.set(key, [...(byTenant.get(key) ?? []), record]);
    }
    const result: TicketRecord[] = [];
    for (const group of byTenant.values()) {
      const [first] = group;
      if (!first) {
        continue;
      }
      const whole = await this.wholeBookReader(operator, first);
      const found = await this.tickets.findMany(
        whole,
        {
          bookId: { $in: group.map((record) => record._id) },
          // 未售(所在分店)+ 遺失·未對號(本的未對號張數;同一次讀)
          $or: [
            { status: TICKET_STATUS.unsold },
            { status: TICKET_STATUS.lost, unmatched: true },
          ],
        },
        { select: "bookId status location orgId unmatched" },
      );
      result.push(...found);
    }
    return result;
  }

  private async namesOf(
    operator: OperatorContext,
    tickets: readonly TicketRecord[],
    events: readonly EventRecord[],
  ): Promise<Names> {
    const places = events.flatMap((event) => [event.from, event.to]);
    // 批售中的本還沒有事件:單據從張的鎖找
    const wholesaleIds = [
      ...events
        .filter((event) => event.refType === WHOLESALE_REF_TYPE)
        .map((event) => event.refId),
      ...tickets.flatMap((ticket) =>
        ticket.lockedBy?.refType === WHOLESALE_REF_TYPE
          ? [ticket.lockedBy.refId]
          : [],
      ),
    ];
    const [orgs, users, cashPoints, serials, wholesales] = await Promise.all([
      this.names.orgNames(operator, [
        ...tickets.flatMap((ticket) => [ticket.orgId, ticket.responsibleOrgId]),
        ...places.map((place) => place?.orgId),
      ]),
      this.names.userNames(
        operator,
        events.map((event) => event.by),
      ),
      this.names.cashPointNames(operator, [
        ...tickets.map((ticket) => ticket.location.cashPointId),
        ...places.map((place) => place?.cashPointId),
      ]),
      this.names.serialNos(operator, [
        ...events.map((event) => event.refId),
        ...wholesaleIds,
      ]),
      this.names.wholesaleDocuments(operator, wholesaleIds),
    ]);
    return { orgs, users, cashPoints, serials, wholesales };
  }

  private ticketModel(
    operator: OperatorContext,
    ticket: TicketRecord,
    names: Names,
  ): LotteryInventoryTicketModel {
    return {
      id: String(ticket._id),
      ticketNo: ticket.ticketNo,
      status: ticket.status,
      locationKind: ticket.location.kind,
      cashPoint: ref(ticket.location.cashPointId, names.cashPoints),
      org: mustRef(ticket.orgId, names.orgs),
      responsibleOrg: ref(ticket.responsibleOrgId, names.orgs),
      locked: ticket.lockedBy !== null,
      lockRefType: ticket.lockedBy?.refType ?? null,
      operable: isOrgVisible(operator, ticket.orgId),
      version: ticket.version,
      unmatched: ticket.unmatched,
      openingSold: isOpeningSold(ticket),
    };
  }

  private placeOf(
    snapshot: TicketStateSnapshot,
    names: Names,
  ): LotteryInventoryPlaceModel {
    return {
      org: mustRef(snapshot.orgId, names.orgs),
      locationKind: snapshot.locationKind,
      cashPoint: ref(snapshot.cashPointId, names.cashPoints),
    };
  }

  /** 未售的張依「分店 + 位置 + 收銀點」分組(「所在」卡)。 */
  private locationsOf(
    tickets: readonly TicketRecord[],
    names: Names,
  ): LotteryInventoryLocationModel[] {
    const groups = new Map<string, LotteryInventoryLocationModel>();
    for (const ticket of tickets) {
      if (ticket.status !== TICKET_STATUS.unsold) {
        continue;
      }
      const key = `${String(ticket.orgId)}|${ticket.location.kind}|${String(ticket.location.cashPointId)}`;
      const group = groups.get(key) ?? {
        place: this.placeOf(
          {
            orgId: ticket.orgId,
            status: ticket.status,
            locationKind: ticket.location.kind,
            cashPointId: ticket.location.cashPointId,
            unmatched: ticket.unmatched,
          },
          names,
        ),
        ticketNos: [],
      };
      group.ticketNos.push(ticket.ticketNo);
      groups.set(key, group);
    }
    return [...groups.values()];
  }

  /**
   * 事件時間軸:同一時間、類型、人、單據、原因、從 → 到的張合成一列(新的在上)。
   */
  private timelineOf(
    events: readonly EventRecord[],
    ticketNos: ReadonlyMap<string, string>,
    names: Names,
    corrections: ReadonlyMap<string, string>,
    firstOpenedAt: Date | null,
    partners: ReadonlyMap<string, LotteryInventoryMatchPartnerModel>,
  ): LotteryInventoryEventModel[] {
    const rows = new Map<string, { event: EventRecord; ticketNos: string[] }>();
    const ticketNoOf = (event: EventRecord) =>
      ticketNos.get(String(event.ticketId)) ?? "";
    for (const event of events) {
      // 對號兩張都在這本:只列張號小的那一筆(「對號 #041 ↔ #042」)
      const partner = partners.get(String(event._id));
      if (
        partner?.bookNo === null &&
        byTicketNo(ticketNoOf(event), partner.ticketNo) > 0
      ) {
        continue;
      }
      const key = [
        event.at.getTime(),
        event.type,
        String(event.by),
        String(event.refId),
        event.reasonKey ?? "",
        placeKey(event.from),
        placeKey(event.to),
        corrections.get(String(event._id)) ?? "",
      ].join("~");
      const row = rows.get(key) ?? { event, ticketNos: [] };
      row.ticketNos.push(ticketNoOf(event));
      rows.set(key, row);
    }
    return [...rows.values()].map(({ event, ticketNos: rowTicketNos }) => ({
      at: event.at,
      type: event.type,
      reopen:
        event.type === TICKET_EVENT_TYPE.open &&
        firstOpenedAt !== null &&
        event.at.getTime() > firstOpenedAt.getTime(),
      ticketNos: rowTicketNos.toSorted(byTicketNo),
      wholeBook: rowTicketNos.length === ticketNos.size,
      from: event.from === null ? null : this.placeOf(event.from, names),
      to: this.placeOf(event.to, names),
      by: ref(event.by, names.users),
      refType: event.refType,
      refId: event.refId === null ? null : String(event.refId),
      refSerialNo:
        event.refId === null
          ? null
          : (names.serials.get(String(event.refId)) ?? null),
      reasonKey: event.reasonKey,
      reasonNote: event.reasonNote,
      correctionOfShift: corrections.get(String(event._id)) ?? null,
      matchPartner: partners.get(String(event._id)) ?? null,
      customerName: WHOLESALE_EVENT_TYPES.has(event.type)
        ? (names.wholesales.get(String(event.refId))?.customerName ?? null)
        : null,
      voidReasonLabel:
        event.type === TICKET_EVENT_TYPE.wholesaleVoid
          ? (names.wholesales.get(String(event.refId))?.voidReasonLabel ?? null)
          : null,
    }));
  }

  /**
   * 這本的對號事件各自互換的另一張(張數店規格 13.2):同本的從已讀的張取;在別本的一次讀(張號、本號)。
   */
  private async matchPartnersOf(
    reader: OperatorContext,
    events: readonly EventRecord[],
    ticketNos: ReadonlyMap<string, string>,
  ): Promise<Map<string, LotteryInventoryMatchPartnerModel>> {
    const matches = events.filter(
      (event) => event.type === TICKET_EVENT_TYPE.match && event.refId !== null,
    );
    const others = matches.flatMap((event) =>
      event.refId === null || ticketNos.has(String(event.refId))
        ? []
        : [event.refId],
    );
    const found =
      others.length === 0
        ? []
        : await this.tickets.findMany(
            reader,
            { _id: { $in: others } },
            { select: "ticketNo bookNo" },
          );
    const otherOf = new Map(
      found.map((ticket) => [
        String(ticket._id),
        { ticketNo: ticket.ticketNo, bookNo: ticket.bookNo },
      ]),
    );
    return new Map(
      matches.flatMap((event) => {
        const key = String(event.refId);
        const same = ticketNos.get(key);
        const partner =
          same === undefined
            ? otherOf.get(key)
            : { ticketNo: same, bookNo: null };
        return partner === undefined ? [] : [[String(event._id), partner]];
      }),
    );
  }

  /**
   * 跨班更正「前期更正,屬於 X 班」(規格 6.12、10.4;使用者 10/08 定案,同即時現金帳的 `correctionOfShift`):
   * 撤銷(當下撤銷、撤銷售出申請完成)和它撤銷的原售出不在同一班 → 原售出那一班;盤點補登的事後更正 → `postCloseOf`
   * 指向的班。讀取時算出(事件 id → 班次的顯示名稱),不另存欄位;同一本的事件都已讀進來,原售出從裡面找。
   */
  private async correctionsOf(
    reader: OperatorContext,
    events: readonly EventRecord[],
  ): Promise<Map<string, string>> {
    const shiftOf = new Map<string, Types.ObjectId>();
    const chronological = events.toReversed();
    const lastSale = new Map<string, EventRecord>();
    for (const event of chronological) {
      const ticketKey = String(event.ticketId);
      if (SALE_EVENT_TYPES.has(event.type)) {
        lastSale.set(ticketKey, event);
      }
      if (event.postCloseOf !== null) {
        shiftOf.set(String(event._id), event.postCloseOf);
        continue;
      }
      if (event.type === TICKET_EVENT_TYPE.saleUndo) {
        const originalShift = lastSale.get(ticketKey)?.shiftId ?? null;
        if (
          originalShift !== null &&
          event.shiftId?.equals(originalShift) !== true
        ) {
          shiftOf.set(String(event._id), originalShift);
        }
      }
    }
    if (shiftOf.size === 0) {
      return new Map();
    }
    const shifts = await this.shifts.findMany(
      reader,
      { _id: { $in: [...shiftOf.values()] } },
      { select: "label" },
    );
    const labelOf = new Map(
      shifts.map((shift) => [String(shift._id), shift.label]),
    );
    return new Map(
      [...shiftOf.entries()].map(([eventId, shiftId]) => [
        eventId,
        labelOf.get(String(shiftId)) ?? "",
      ]),
    );
  }

  /**
   * 成本卡:整本 = 本上的快照(成本 ÷ 標準張數)。零散本(有零散點收紀錄的本)= 每一批的張號、率與金額
   * (點收紀錄;H-2),成本 = 各批加總、單張成本 = 加總 ÷ 進貨張數(平均)。作廢的批(張已回到未進貨)不列。
   */
  private async costOf(
    reader: OperatorContext,
    record: BookRecord,
    tickets: readonly TicketRecord[],
    names: Names,
  ): Promise<LotteryInventoryCostModel> {
    const receipts = await this.receipts.findMany(
      reader,
      { bookId: record._id, "ticketNos.0": { $exists: true } },
      {
        select: "submissionId ticketNos rate amount receivedAt",
        sort: { receivedAt: 1 },
      },
    );
    const statusOf = new Map(
      tickets.map((ticket) => [ticket.ticketNo, ticket.status]),
    );
    const batches = receipts
      .filter((receipt) =>
        receipt.ticketNos.some(
          (no) => statusOf.get(no) !== TICKET_STATUS.notPurchased,
        ),
      )
      .map((receipt) => ({
        refId: String(receipt.submissionId),
        refSerialNo: names.serials.get(String(receipt.submissionId)) ?? null,
        ticketNos: receipt.ticketNos,
        rate: receipt.rate ?? record.rate,
        cost: receipt.amount ?? 0,
      }));
    if (batches.length === 0) {
      return {
        rate: record.rate,
        cost: record.cost,
        unitCost: record.cost / record.standardTickets,
        batches: [],
      };
    }
    const cost = batches.reduce((sum, batch) => sum + batch.cost, 0);
    const count = batches.reduce(
      (sum, batch) => sum + batch.ticketNos.length,
      0,
    );
    return { rate: record.rate, cost, unitCost: cost / count, batches };
  }

  /**
   * 來源:進貨與調入的單據(依單據合併,舊的在上);批售單(規格 21.5)接在後面:批售中看張的鎖(`reviewing`)、
   * 批售事件(`shipped`)、有取消批售事件(`voided`)。
   */
  private sourcesOf(
    tickets: readonly TicketRecord[],
    events: readonly EventRecord[],
    ticketNos: ReadonlyMap<string, string>,
    names: Names,
  ): LotteryInventorySourceModel[] {
    const sources = new Map<string, LotteryInventorySourceModel>();
    const voided = new Set(
      events
        .filter((event) => event.type === TICKET_EVENT_TYPE.wholesaleVoid)
        .map((event) => String(event.refId)),
    );
    const isWholesale = (event: EventRecord) =>
      event.type === TICKET_EVENT_TYPE.wholesale;
    for (const event of events.toReversed()) {
      if (!SOURCE_EVENT_TYPES.has(event.type)) {
        continue;
      }
      const key = `${event.type}|${String(event.refId)}`;
      const source = sources.get(key) ?? {
        type: event.type,
        refId: event.refId === null ? null : String(event.refId),
        refSerialNo:
          event.refId === null
            ? null
            : (names.serials.get(String(event.refId)) ?? null),
        at: event.at,
        ticketNos: [],
        wholesaleState: isWholesale(event)
          ? shippedStateOf(voided, event.refId)
          : null,
        customerName: isWholesale(event)
          ? (names.wholesales.get(String(event.refId))?.customerName ?? null)
          : null,
      };
      source.ticketNos.push(ticketNos.get(String(event.ticketId)) ?? "");
      sources.set(key, source);
    }
    for (const ticket of tickets) {
      const lock = ticket.lockedBy;
      if (lock?.refType !== WHOLESALE_REF_TYPE) {
        continue;
      }
      const key = `lock|${String(lock.refId)}`;
      const source = sources.get(key) ?? {
        type: TICKET_EVENT_TYPE.wholesale,
        refId: String(lock.refId),
        refSerialNo: names.serials.get(String(lock.refId)) ?? null,
        at: null,
        ticketNos: [],
        wholesaleState: "reviewing",
        customerName:
          names.wholesales.get(String(lock.refId))?.customerName ?? null,
      };
      source.ticketNos.push(ticket.ticketNo);
      sources.set(key, source);
    }
    return [...sources.values()];
  }

  /**
   * 這本沒有未售、而且有待查或遺失的張 → 狀態列(最近一筆待查 / 遺失事件的時間、單據、責任分店;使用者 10/27
   * 定案:例如賣 10 張、其餘 90 張待查也出現)。[整本尋回] 只算待查 / 遺失的張。
   */
  private investigationOf(
    usable: readonly TicketRecord[],
    events: readonly EventRecord[],
    names: Names,
  ): LotteryInventoryBookDetailModel["investigation"] {
    const first = usable.find((ticket) =>
      (MISSING_STATUSES as readonly string[]).includes(ticket.status),
    );
    if (
      !first ||
      usable.some((ticket) => ticket.status === TICKET_STATUS.unsold)
    ) {
      return null;
    }
    const latest = events.find(
      (event) =>
        event.type === TICKET_EVENT_TYPE.investigate ||
        event.type === TICKET_EVENT_TYPE.lose,
    );
    const status = usable.some(
      (ticket) => ticket.status === TICKET_STATUS.investigating,
    )
      ? TICKET_STATUS.investigating
      : TICKET_STATUS.lost;
    return {
      status,
      at: latest?.at ?? null,
      refType: latest?.refType ?? null,
      refSerialNo:
        latest?.refId == null
          ? null
          : (names.serials.get(String(latest.refId)) ?? null),
      responsibleOrg: ref(first.responsibleOrgId, names.orgs),
    };
  }
}

/**
 * 待查·遺失一列的張數與成本:扣掉還沒標的跳號(實體不存在;不超過這一列的張數),成本扣同樣張數 ×
 * 這一列的平均單張成本。
 */
function withoutPendingSkipFigures(
  tickets: readonly { unitCost: number }[],
  pendingSkipCount: number,
): { tickets: number; cost: number } {
  const total = tickets.reduce((sum, ticket) => sum + ticket.unitCost, 0);
  const deducted = Math.min(pendingSkipCount, tickets.length);
  if (deducted <= 0) {
    return { tickets: tickets.length, cost: total };
  }
  const count = tickets.length - deducted;
  return { tickets: count, cost: (total * count) / tickets.length };
}

/**
 * 待查·遺失分頁的未對號列(張數店規格 7.9、13.2,Figma CS-21):系統預設帶入的待查 / 遺失·未對號依
 * 「遊戲 × 責任分店 × 來源盤點」一列(來源盤點 = 這張最近一筆「待查」事件的盤點單;同一列的狀態一樣,
 * 確認遺失後保留未對號記號、改列在遺失)。展開看本與張號;不給 [尋回]。
 */
function unmatchedInvestigationRowsOf(
  tickets: readonly TicketRecord[],
  context: {
    events: readonly EventRecord[];
    bookOf: ReadonlyMap<string, BookRecord>;
    gameOf: ReadonlyMap<string, { name: string; unitPrice: number }>;
    stocktakeTypes: ReadonlyMap<string, string>;
    serials: ReadonlyMap<string, string>;
    orgs: ReadonlyMap<string, string>;
    canShowCost: boolean;
    ticketModel: (ticket: TicketRecord) => LotteryInventoryTicketModel;
    daysOf: (at: Date | null) => number | null;
  },
): LotteryInvestigationRowModel[] {
  const groups = new Map<
    string,
    { tickets: TicketRecord[]; source: EventRecord | undefined }
  >();
  for (const ticket of tickets) {
    // 事件依時間新到舊:第一筆「待查」= 這張的來源盤點
    const source = context.events.find(
      (event) =>
        event.ticketId.equals(ticket._id) &&
        event.type === TICKET_EVENT_TYPE.investigate,
    );
    const key = [
      String(ticket.gameId),
      String(ticket.responsibleOrgId),
      String(source?.refId ?? null),
      ticket.status,
    ].join("|");
    const group = groups.get(key) ?? { tickets: [], source };
    group.tickets.push(ticket);
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ tickets: list, source }) => {
    const [first] = list;
    if (first === undefined) {
      return [];
    }
    const ticketIds = new Set(list.map((ticket) => String(ticket._id)));
    const latest = context.events.find((event) =>
      ticketIds.has(String(event.ticketId)),
    );
    const game = context.gameOf.get(String(first.gameId));
    const byBook = new Map<string, TicketRecord[]>();
    for (const ticket of list) {
      const key = String(ticket.bookId);
      byBook.set(key, [...(byBook.get(key) ?? []), ticket]);
    }
    const at = latest?.at ?? null;
    return [
      {
        bookId: String(first.bookId),
        bookNo: "",
        gameCode: context.bookOf.get(String(first.bookId))?.gameCode ?? "",
        gameName: game?.name ?? "",
        unitPrice: game?.unitPrice ?? 0,
        status: first.status,
        responsibleOrg: ref(first.responsibleOrgId, context.orgs),
        refType: source?.refType ?? null,
        refSerialNo:
          source?.refId == null
            ? null
            : (context.serials.get(String(source.refId)) ?? null),
        at,
        days: context.daysOf(at),
        cost: context.canShowCost
          ? Math.round(list.reduce((sum, ticket) => sum + ticket.unitCost, 0))
          : null,
        ticketCount: list.length,
        tickets: list
          .toSorted((a, b) => byTicketNo(a.ticketNo, b.ticketNo))
          .map((ticket) => context.ticketModel(ticket)),
        bookSource: null,
        unmatched: true,
        sourceStocktakeType:
          source?.refId == null
            ? null
            : (context.stocktakeTypes.get(String(source.refId)) ?? null),
        unmatchedBooks: [...byBook.entries()].map(([bookId, items]) => ({
          bookId,
          bookNo: context.bookOf.get(bookId)?.bookNo ?? items[0]?.bookNo ?? "",
          ticketNos: items
            .map((ticket) => ticket.ticketNo)
            .toSorted(byTicketNo),
        })),
      },
    ];
  });
}
