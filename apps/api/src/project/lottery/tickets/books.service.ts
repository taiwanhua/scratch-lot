import { Injectable } from "@nestjs/common";
import type { ClientSession, Types } from "mongoose";

import {
  BOOK_COUNT_KEYS,
  type BookDisplayState,
  type BookTicketCounts,
  LAST_TICKET_NO_MAX,
  OPENING_REF_TYPE,
  TICKET_EVENT_TYPE,
  TICKET_LOCATION_KIND,
  TICKET_STATUS,
  bookDisplayStateOf,
  bookKeyOf,
  emptyBookCounts,
  formatTicketNo,
  holdingsOf,
  holdingsWithoutPendingSkips,
  isOpeningBookOpened,
  normalizeBookNo,
  openingSoldPlaceOf,
  pendingSkipCountOf,
  remainingOfCounts,
  ticketEventIdOf,
  ticketKeyOf,
  totalOfCounts,
} from "@repo/domain/project/lottery";

import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { LotteryGamesRepository } from "../../database/lottery-games/lottery-games.repository";
import {
  type LotteryBookDocument,
  LotteryBooksRepository,
  LotteryTicketEventsRepository,
  LotteryTicketsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import { tenantOfOperator } from "../master-data-tenant";
import {
  INVENTORY_REASONS,
  notFoundError,
  validationError,
} from "./inventory-error";
import { snapshotOf } from "./ticket-ledger.service";

type BookRecord = Persisted<LotteryBookDocument>;

/** `createBook` 的輸入(進貨點收一本;P18 呼叫)。 */
export interface CreateBookInput {
  /** 點收的分店(這本的所在分店;要在操作者的可見範圍內)。 */
  orgId: Types.ObjectId;
  gameId: Types.ObjectId;
  /** 本號:6 位(自動補 0)或 7 位。 */
  bookNo: string;
  /** 印刷版別;不給 = "1"。 */
  printVersion?: string;
  /** 迄號:≥ 標準張數且 ≤ 999。 */
  lastTicketNo: number;
  /** 批購金額率(整數 %;小數四捨五入)。 */
  rate: number;
  /** 成本(元;小數四捨五入)。 */
  cost: number;
  purchaseSubmissionId?: Types.ObjectId | null;
  purchasedAt?: Date | null;
  purchaseDealerId?: Types.ObjectId | null;
  /** 點收時間;不給 = 現在。 */
  at?: Date;
  /**
   * 零散進貨(進貨單「零散」列):給了就只有這些張號(三位字串)是未售、在庫存、寫「進貨」事件,其他張建成
   * 「未進貨」、不寫事件(不算已給本數)。`cost` 是這一批的金額(本上的進貨快照 = 第一批),單張成本另給。
   */
  purchasedTicketNos?: readonly string[];
  /** 單張成本;不給 = 成本 ÷ 標準張數(整本)。零散進貨 = 這一批的金額 ÷ 張數。 */
  unitCost?: number;
  /**
   * 期初建檔(期初建檔規格 2.2、2.3):給了就照計畫建每一張的現況(導入前已賣出 / 跳號 / 檯面或庫存),
   * 事件寫「期初建檔」、本記來源。計畫由呼叫端先以 `openingPlanProblemOf` 檢查。
   */
  opening?: OpeningBookPlan;
}

/** 期初建檔一本的計畫(張號三位字串;`cashPointId: null` = 庫存)。 */
export interface OpeningBookPlan {
  soldTicketNos: readonly string[];
  skippedTicketNos: readonly string[];
  placements: readonly {
    cashPointId: Types.ObjectId | null;
    ticketNos: readonly string[];
  }[];
}

interface TicketLocationValue {
  kind: "stock" | "counter";
  cashPointId: Types.ObjectId | null;
}

/**
 * 新建的本的跳號、張數、拆本時間與來源。進貨:建本時全部在庫存(之後只經帳本 `$inc`)、從沒拆過;
 * 期初建檔:照計畫(拆過的本記建檔時間,規格 2.3)。
 */
function bookStateOf(
  input: CreateBookInput,
  actorId: Types.ObjectId | null,
  at: Date,
) {
  const plan = input.opening;
  if (plan === undefined) {
    const purchased = input.purchasedTicketNos?.length ?? input.lastTicketNo;
    return {
      skippedTicketNos: [],
      ticketCounts: {
        ...emptyBookCounts(),
        stock: purchased,
        notPurchased: input.lastTicketNo - purchased,
      },
      firstOpenedAt: null,
      source: "purchase" as const,
      openedBy: null,
      openingAt: null,
    };
  }
  return {
    skippedTicketNos: plan.skippedTicketNos.toSorted((a, b) =>
      a.localeCompare(b),
    ),
    ticketCounts: openingStatesOf(plan).counts,
    firstOpenedAt: isOpeningBookOpened(plan) ? at : null,
    source: "opening" as const,
    openedBy: actorId,
    openingAt: at,
  };
}

/** 期初建檔:每一張建檔後的狀態與位置(沒列到的張 = 庫存未售,呼叫端已檢查過不會有)。 */
function openingStatesOf(plan: OpeningBookPlan): {
  stateOf: (ticketNo: string) => {
    status: "unsold" | "sold" | "skipped";
    location: TicketLocationValue;
  };
  counts: BookTicketCounts;
} {
  const located = new Map<string, TicketLocationValue>();
  for (const placement of plan.placements) {
    const location: TicketLocationValue =
      placement.cashPointId === null
        ? { kind: TICKET_LOCATION_KIND.stock, cashPointId: null }
        : {
            kind: TICKET_LOCATION_KIND.counter,
            cashPointId: placement.cashPointId,
          };
    for (const no of placement.ticketNos) {
      located.set(no, location);
    }
  }
  const soldPlaceId = openingSoldPlaceOf(
    plan.placements.map((placement) => ({
      cashPointId:
        placement.cashPointId === null ? null : String(placement.cashPointId),
      ticketNos: placement.ticketNos,
    })),
  );
  const soldLocation: TicketLocationValue =
    soldPlaceId === null
      ? { kind: TICKET_LOCATION_KIND.stock, cashPointId: null }
      : {
          kind: TICKET_LOCATION_KIND.counter,
          cashPointId:
            plan.placements.find(
              (placement) => String(placement.cashPointId) === soldPlaceId,
            )?.cashPointId ?? null,
        };
  const sold = new Set(plan.soldTicketNos);
  const skipped = new Set(plan.skippedTicketNos);
  const counts = emptyBookCounts();
  for (const location of located.values()) {
    counts[location.kind === "stock" ? "stock" : "counter"] += 1;
  }
  counts.sold = sold.size;
  return {
    stateOf: (ticketNo) => {
      if (sold.has(ticketNo)) {
        return { status: TICKET_STATUS.sold, location: soldLocation };
      }
      if (skipped.has(ticketNo)) {
        // 跳號跟著期初已售放(實體不存在,位置只是記錄)
        return { status: TICKET_STATUS.skipped, location: soldLocation };
      }
      return {
        status: TICKET_STATUS.unsold,
        location: located.get(ticketNo) ?? {
          kind: TICKET_LOCATION_KIND.stock,
          cashPointId: null,
        },
      };
    },
    counts,
  };
}

/** 本的張數與狀態(規格 7.1:張數讀本上的欄位,狀態由張數算出)。 */
export interface BookStats {
  pendingSkipCount: number;
  remainingCount: number;
  totalCount: number;
  /** 各分店持有的未售張數。 */
  holdings: { orgId: string; count: number }[];
  state: BookDisplayState;
}

/**
 * 本上的張數(舊資料沒有某一格 → 0)。逐格讀:讀回的本是 Mongoose 文件時 `ticketCounts` 是子文件,
 * 不能直接展開。
 */
export function countsOfBook(book: {
  ticketCounts?: Partial<BookTicketCounts> | null;
}): BookTicketCounts {
  const counts = emptyBookCounts();
  for (const key of BOOK_COUNT_KEYS) {
    counts[key] = book.ticketCounts?.[key] ?? 0;
  }
  return counts;
}

/**
 * 本的待標註張數(迄號 − 標準張數 − 已標跳號 − 未進貨)。讀本時要帶 `ticketCounts`(未進貨張數在裡面),
 * 只 select 部分欄位的讀法要一起選。
 */
export function pendingSkipCountOfBook(book: {
  lastTicketNo: string;
  standardTickets: number;
  skippedTicketNos: readonly string[];
  ticketCounts: Partial<BookTicketCounts> | null | undefined;
}): number {
  return pendingSkipCountOf(
    Number(book.lastTicketNo),
    book.standardTickets,
    book.skippedTicketNos.length,
    countsOfBook(book).notPurchased,
  );
}

/**
 * 單張成本 = 成本 ÷ 標準張數(跳號的張實體不存在、不算成本)。**不四捨五入**:存除出來的值,
 * 一本的單張成本加總 = 這本的成本;報表加總單張成本後再四捨五入到元。
 */
export function unitCostOf(cost: number, standardTickets: number): number {
  return cost / standardTickets;
}

/**
 * 本(專案規格 7.1;正本 `docs/modules/project/inventory.md`「資料與帳本」)。
 *
 * - `createBook`:進貨點收與期初建檔用,以操作者自己的範圍寫。本號補 0、本編號、迄號範圍、起號 001、
 *   一次建立全部的張與每張一筆事件(版本 1);在呼叫端的交易裡。進貨點收:全部在庫存、跳號待拆本時標註、
 *   事件「進貨」。期初建檔(`opening`):照計畫建每一張的現況、事件「期初建檔」、本記來源與建檔人
 * - `statsOf`:待標註、剩餘、總張數、各分店未售張數、顯示狀態
 */
@Injectable()
export class LotteryBooksService {
  constructor(
    private readonly books: LotteryBooksRepository,
    private readonly tickets: LotteryTicketsRepository,
    private readonly events: LotteryTicketEventsRepository,
    private readonly games: LotteryGamesRepository,
    private readonly orgs: OrgsRepository,
  ) {}

  async createBook(
    session: ClientSession,
    operator: OperatorContext,
    input: CreateBookInput,
  ): Promise<{ book: BookRecord; pendingSkipCount: number }> {
    const tenant = tenantOfOperator(operator);
    if (tenant?.tenantId == null) {
      throw notFoundError("找不到所在租戶");
    }
    // 遊戲是全租戶共用的主檔(資料共用 wholeTenant),點收人讀得到
    const game = await this.games.findOne(
      operator,
      { _id: input.gameId },
      { session },
    );
    if (!game) {
      throw notFoundError("遊戲不存在");
    }
    const bookNo = normalizeBookNo(input.bookNo);
    if (bookNo === null) {
      throw validationError("本號要 6 或 7 位數字", ["bookNo"]);
    }
    const standardTickets = game.ticketsPerBook;
    if (
      !Number.isInteger(input.lastTicketNo) ||
      input.lastTicketNo < standardTickets ||
      input.lastTicketNo > LAST_TICKET_NO_MAX
    ) {
      throw validationError(
        `迄號要在 ${String(standardTickets)} 到 ${String(LAST_TICKET_NO_MAX)} 之間`,
        ["lastTicketNo"],
        INVENTORY_REASONS.lastTicketNoOutOfRange,
      );
    }
    // 本編號的租戶 = 點收分店的租戶:點收分店要在操作者當前組織的租戶裡(同時屬於兩個租戶的人
    // 不能拿甲租戶的身分點收到乙租戶的店;反查整個租戶的組織樹)
    const tenantTree = await tenantBoundaryContext(
      this.orgs,
      operator,
      tenant.tenantId,
    );
    if (
      tenantTree.visibleOrgIds !== "all" &&
      !tenantTree.visibleOrgIds.some((id) => id.equals(input.orgId))
    ) {
      throw validationError(
        "點收分店不在目前組織的租戶",
        ["orgId"],
        INVENTORY_REASONS.storeOutsideTenant,
      );
    }
    const bookKey = bookKeyOf(game.gameCode, bookNo);
    if (
      await this.books.existsInTenant(
        operator,
        tenant.tenantId,
        { bookKey },
        { session },
      )
    ) {
      throw validationError(
        input.opening === undefined ? "這本已經點收過" : "這本已經在系統裡",
        ["bookNo"],
        INVENTORY_REASONS.bookKeyDuplicate,
      );
    }
    const cost = Math.round(input.cost);
    const at = input.at ?? new Date();
    const opening =
      input.opening === undefined ? null : openingStatesOf(input.opening);
    const book = await this.books.create(
      operator,
      {
        orgId: input.orgId,
        gameId: game._id,
        gameCode: game.gameCode,
        bookNo,
        bookKey,
        printVersion: input.printVersion ?? "1",
        holderOrgIds: [input.orgId],
        purchaseSubmissionId: input.purchaseSubmissionId ?? null,
        purchasedAt: input.purchasedAt ?? null,
        purchaseDealerId: input.purchaseDealerId ?? null,
        rate: Math.round(input.rate),
        cost,
        standardTickets,
        firstTicketNo: formatTicketNo(1),
        lastTicketNo: formatTicketNo(input.lastTicketNo),
        lockedTicketCount: 0,
        status: "normal",
        ...bookStateOf(input, operator.actorId, at),
      },
      { session },
    );
    const unitCost = input.unitCost ?? unitCostOf(cost, standardTickets);
    const purchased =
      input.purchasedTicketNos === undefined
        ? null
        : new Set(input.purchasedTicketNos);
    const tickets = await this.tickets.createMany(
      operator,
      Array.from({ length: input.lastTicketNo }, (_, index) => {
        const ticketNo = formatTicketNo(index + 1);
        const state = opening?.stateOf(ticketNo) ?? {
          // 零散進貨:沒進的張 = 未進貨(位置只是記錄,實體不在本租戶)
          status:
            purchased === null || purchased.has(ticketNo)
              ? TICKET_STATUS.unsold
              : TICKET_STATUS.notPurchased,
          location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
        };
        return {
          orgId: input.orgId,
          bookId: book._id,
          gameId: game._id,
          bookNo,
          ticketNo,
          ticketKey: ticketKeyOf(game.gameCode, bookNo, ticketNo),
          status: state.status,
          location: state.location,
          // 期初已售:售出來源 = 期初、沒有售出事件(期初建檔規格 2.2)
          ...(state.status === TICKET_STATUS.sold
            ? {
                soldAt: at,
                soldBy: operator.actorId,
                soldSource: "opening" as const,
                saleEventId: null,
                unmatched: false,
              }
            : {}),
          lockedBy: null,
          responsibleOrgId: null,
          unitCost,
          version: 1,
        };
      }),
      { session },
    );
    await this.events.createMany(
      operator,
      // 未進貨的張不寫事件(不算進貨、不算已給本數;之後零散進貨點收才寫「進貨」)
      tickets
        .filter((ticket) => ticket.status !== TICKET_STATUS.notPurchased)
        .map((ticket) => ({
          orgId: input.orgId,
          eventId: ticketEventIdOf(String(ticket._id), 1),
          ticketId: ticket._id,
          bookId: book._id,
          gameId: game._id,
          at,
          by: operator.actorId,
          type:
            opening === null
              ? TICKET_EVENT_TYPE.purchase
              : TICKET_EVENT_TYPE.opening,
          from: null,
          to: snapshotOf(ticket),
          ...(opening !== null && ticket.location.kind === "counter"
            ? { cashPointId: ticket.location.cashPointId }
            : {}),
          quantity: 1,
          amount: 0,
          cost: unitCost,
          cashEffect: "none" as const,
          ...(opening === null
            ? {
                refType: input.purchaseSubmissionId ? "purchase" : null,
                refId: input.purchaseSubmissionId ?? null,
              }
            : { refType: OPENING_REF_TYPE, refId: book._id }),
        })),
      { session },
    );
    return {
      book,
      pendingSkipCount: pendingSkipCountOf(
        input.lastTicketNo,
        standardTickets,
        input.opening?.skippedTicketNos.length ?? 0,
        input.purchasedTicketNos === undefined
          ? 0
          : input.lastTicketNo - input.purchasedTicketNos.length,
      ),
    };
  }

  /**
   * 把本的迄號延長到 `lastTicketNo`:補建多出來的張(「未進貨」、不寫事件),本的迄號與未進貨張數跟著加。
   * 零散進貨的這一批超過迄號(點收時)與「改成跳號」(迄號 + N,M-4)用;在呼叫端的交易裡。
   * 補建的張放在 `orgId`(這一批的進貨分店 / 本的所在分店)。回補了幾張。
   */
  async extendBook(
    session: ClientSession,
    operator: OperatorContext,
    book: BookRecord,
    lastTicketNo: number,
    orgId: Types.ObjectId,
  ): Promise<number> {
    const from = Number(book.lastTicketNo);
    if (lastTicketNo <= from) {
      return 0;
    }
    if (lastTicketNo > LAST_TICKET_NO_MAX) {
      throw validationError(
        `迄號不能超過 ${String(LAST_TICKET_NO_MAX)}`,
        ["lastTicketNo"],
        INVENTORY_REASONS.lastTicketNoOutOfRange,
      );
    }
    const count = lastTicketNo - from;
    const unitCost = unitCostOf(book.cost, book.standardTickets);
    await this.tickets.createMany(
      operator,
      Array.from({ length: count }, (_, index) => {
        const ticketNo = formatTicketNo(from + index + 1);
        return {
          orgId,
          bookId: book._id,
          gameId: book.gameId,
          bookNo: book.bookNo,
          ticketNo,
          ticketKey: ticketKeyOf(book.gameCode, book.bookNo, ticketNo),
          status: TICKET_STATUS.notPurchased,
          location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
          lockedBy: null,
          responsibleOrgId: null,
          unitCost,
          version: 1,
        };
      }),
      { session },
    );
    // 本在別家分店時(零散本的第二批在另一家店點收)以租戶邊界寫
    const writer = await tenantBoundaryContext(
      this.orgs,
      operator,
      book.tenantId,
    );
    await this.books.updateMany(
      writer,
      { _id: book._id },
      {
        $set: { lastTicketNo: formatTicketNo(lastTicketNo) },
        $inc: { "ticketCounts.notPurchased": count },
      },
      { session },
    );
    return count;
  }

  /**
   * 本的張數與狀態。本以操作者自己的範圍讀(讀取放行:所在分店或持有任何一張的分店看得到);剩餘 / 總張數 /
   * 狀態讀本上的張數欄位,各分店的未售張數才以租戶邊界上下文讀這本未售的張(反查)。讀不到 → `NOT_FOUND`。
   */
  async statsOf(
    operator: OperatorContext,
    bookId: Types.ObjectId,
  ): Promise<BookStats> {
    const book = await this.books.findById(operator, bookId);
    if (!book?.tenantId) {
      throw notFoundError("本不存在");
    }
    const whole = await tenantBoundaryContext(
      this.orgs,
      operator,
      book.tenantId,
    );
    const unsold = await this.tickets.findMany(
      whole,
      { bookId: book._id, status: TICKET_STATUS.unsold },
      { select: "status location orgId" },
    );
    const pendingSkipCount = pendingSkipCountOfBook(book);
    const counts = countsOfBook(book);
    return {
      pendingSkipCount,
      remainingCount: remainingOfCounts(counts, pendingSkipCount),
      totalCount: totalOfCounts(counts, pendingSkipCount),
      holdings: [
        ...holdingsWithoutPendingSkips(
          holdingsOf(
            unsold.map((ticket) => ({
              status: ticket.status,
              locationKind: ticket.location.kind,
              storeOrgId: String(ticket.orgId),
            })),
          ),
          counts,
          pendingSkipCount,
        ),
      ].map(([orgId, count]) => ({ orgId, count })),
      state: bookDisplayStateOf({
        counts,
        firstOpenedAt: book.firstOpenedAt,
        revoked: book.status === "revoked",
      }),
    };
  }
}
