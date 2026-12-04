import { Injectable } from "@nestjs/common";
import { GraphQLError } from "graphql";
import { type ClientSession, Types } from "mongoose";

import {
  INVENTORY_PERMISSIONS,
  STORE_PERMISSIONS,
  type ScrapBlock,
  TICKET_EVENT_TYPE,
  TICKET_LOCATION_KIND,
  TICKET_STATUS,
  type TicketStatus,
  isMatchingCountMode,
  scrapBlockOf,
} from "@repo/domain/project/lottery";
import { LOTTERY_FIELD_CATEGORY_KEYS } from "@repo/domain/project/lottery-fields";

import { authError } from "../../../auth/auth-error";
import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { TransactionService } from "../../../database/transaction";
import { FieldOptionsService } from "../../../fields/field-options.service";
import {
  LotteryBooksRepository,
  type LotteryTicketDocument,
  LotteryTicketsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import { parseId } from "../accounts/accounts-util";
import { LOTTERY_FIELD_CATEGORIES } from "../field-options/lottery-field-options";
import { tenantOfOperator } from "../master-data-tenant";
import { StoreCountModeService } from "../settings/store-count-mode.service";
import {
  StoreMatching,
  afterMatchOf,
  matchEventsOf,
  ticketCopyOf,
} from "../store/store-matching";
import {
  LotteryBooksService,
  pendingSkipCountOfBook,
} from "../tickets/books.service";
import {
  INVENTORY_REASONS,
  crossStoreForbiddenError,
  notFoundError,
  recoverTargetForbiddenError,
  ticketConflictError,
  validationError,
} from "../tickets/inventory-error";
import { TicketLedgerService } from "../tickets/ticket-ledger.service";
import type { TicketEventInput } from "../tickets/ticket-ledger.types";
import type {
  LotteryTicketVersionInput,
  MarkLotterySkippedTicketsInput,
  RecoverLotteryTicketsInput,
  ScrapLotteryTicketsInput,
  SkipLotteryNotPurchasedTicketsInput,
  SwapLotterySkippedTicketInput,
  UndoLotteryScrapInput,
} from "./dto/lottery-inventory.input";
import { InventoryAccess } from "./inventory-access";
import { InventoryNames } from "./inventory-names";
import { InventoryViewService } from "./inventory-view.service";
import type { LotteryInventoryActionPayload } from "./models/lottery-inventory.model";
import { isVisibleStore } from "./store-orgs";

type TicketRecord = Persisted<LotteryTicketDocument>;

/** 這幾張的狀態不能做這件事(`extensions.ticketIds` 列出不合的張)。 */
function statusNotAllowedError(
  message: string,
  ticketIds: readonly string[],
): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: "VALIDATION_FAILED",
      reason: INVENTORY_REASONS.ticketStatusNotAllowed,
      fields: ["tickets"],
      ticketIds,
    },
  });
}

/** 報廢不合(`SCRAP_NOT_ALLOWED`;`scrapBlock` = 第一個擋到的原因)。 */
function scrapNotAllowedError(
  block: ScrapBlock,
  ticketIds: readonly string[],
): GraphQLError {
  return new GraphQLError("these tickets cannot be scrapped", {
    extensions: {
      code: "VALIDATION_FAILED",
      reason: INVENTORY_REASONS.scrapNotAllowed,
      fields: ["tickets"],
      scrapBlock: block,
      ticketIds,
    },
  });
}

/** 系統預設帶入的狀態(張數店的已售 / 待查 / 遺失·未對號;7.10 更正跳號時先移給同位置一張未售)。 */
const GUESSED_STATUSES: ReadonlySet<TicketStatus> = new Set([
  TICKET_STATUS.sold,
  TICKET_STATUS.investigating,
  TICKET_STATUS.lost,
]);
const isGuessed = (ticket: TicketRecord): boolean =>
  ticket.unmatched && GUESSED_STATUSES.has(ticket.status);

/** 輸入的張(去重、id 合法);空 → `VALIDATION_FAILED`。 */
function ticketRefsOf(
  tickets: readonly LotteryTicketVersionInput[],
): { id: Types.ObjectId; version: number }[] {
  const unique = new Map<string, { id: Types.ObjectId; version: number }>();
  for (const ticket of tickets) {
    if (!Types.ObjectId.isValid(ticket.ticketId)) {
      throw validationError("張的 id 不合法", ["tickets"]);
    }
    unique.set(ticket.ticketId, {
      id: new Types.ObjectId(ticket.ticketId),
      version: ticket.version,
    });
  }
  if (unique.size === 0) {
    throw validationError("請選擇張", ["tickets"]);
  }
  return [...unique.values()];
}

/**
 * 庫存管理的寫入(專案規格 7.3、7.4;正本 `docs/modules/project/inventory.md`):對調跳號、尋回、報廢。
 * 張的狀態與事件一律經帳本(`TicketLedgerService`),在同一個交易;權限由 resolver 的
 * `@RequirePermission` 守,這裡檢查業務規則與原因(欄位管理的原因類別,選「其他」說明必填)。
 */
@Injectable()
export class InventoryActionsService {
  constructor(
    private readonly tickets: LotteryTicketsRepository,
    private readonly books: LotteryBooksRepository,
    private readonly orgs: OrgsRepository,
    private readonly ledger: TicketLedgerService,
    private readonly view: InventoryViewService,
    private readonly fieldOptions: FieldOptionsService,
    private readonly access: InventoryAccess,
    private readonly names: InventoryNames,
    private readonly transactions: TransactionService,
    private readonly matching: StoreMatching,
    private readonly countModes: StoreCountModeService,
    private readonly bookService: LotteryBooksService,
  ) {}

  /**
   * 對調跳號(`inventory.mark-skipped`;規格 7.3「更正跳號」,使用者 10/26 定案做法 D):這本的一張跳號
   * (記在哪家店都可以)與一張未售對調,一次一對、帶版本。未售那張要在操作者的範圍內、未鎖定、不在途。
   *
   * - 跳號那張 → 未售(「取消跳號」),**接手配對那張的所在分店、位置、單張成本**(規格 7.x 例外:更正跳號時,
   *   改回未售的張歸到做更正的那家店);所在分店不同時以帳本的跨店寫入換店(留一筆換店稽核)
   * - 未售那張 → 跳號(「跳號」);跳號不算任何店的庫存,一張換一張、成本中性
   * - 原因必填(欄位管理「更正跳號原因」,選「其他」要填說明);兩筆事件同一個時間、同一個交易
   */
  async swapSkip(
    operator: OperatorContext,
    input: SwapLotterySkippedTicketInput,
  ): Promise<LotteryInventoryActionPayload> {
    const book = await this.view.mustBook(operator, input.bookId);
    const [skippedRef, unsoldRef] = [input.skipped, input.unsold].map(
      (ticket) => ticketRefsOf([ticket])[0],
    );
    if (
      skippedRef === undefined ||
      unsoldRef === undefined ||
      skippedRef.id.equals(unsoldRef.id)
    ) {
      throw validationError("要選一張跳號與一張未售", ["tickets"]);
    }
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.skipCorrectionReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const tenantId = tenantOfOperator(operator)?.tenantId ?? null;
    if (tenantId === null) {
      throw notFoundError("找不到所在租戶");
    }
    const whole = await this.view.wholeBookReader(operator, book);
    await this.transactions.withTransaction(async (session) => {
      // 讀整本(跳號那張可能記在別家店)
      const found = await this.tickets.findMany(
        whole,
        { bookId: book._id, _id: { $in: [skippedRef.id, unsoldRef.id] } },
        { session },
      );
      const skipped = found.find((ticket) => ticket._id.equals(skippedRef.id));
      const unsold = found.find((ticket) => ticket._id.equals(unsoldRef.id));
      if (skipped === undefined || unsold === undefined) {
        throw notFoundError("有幾張不在這本");
      }
      // 未售那張要能操作;跳號那張記在哪家店都可以(跳號不算任何店的庫存)
      this.assertOperable(operator, [unsold]);
      this.assertStatuses(
        [skipped],
        [TICKET_STATUS.skipped],
        "要改回未售的不是跳號",
      );
      const at = new Date();
      // 張數店與轉換中:跳號那張要刷或手輸(實體在手上);要改標跳號的若是系統預設帶入的狀態,
      // 先把這個狀態移給同位置一張未售(對號,張數店規格 7.10)
      const counting = isMatchingCountMode(
        await this.countModes.modeOf(operator, unsold.orgId),
      );
      if (counting && input.scanned !== true) {
        throw validationError(
          "張數店的更正跳號要刷條碼或手輸實體在手上的那張",
          ["skipped"],
          INVENTORY_REASONS.countStoreScanOnly,
        );
      }
      const { target, events: handOver } = await this.handOverGuessOf(
        operator,
        ticketCopyOf(unsold, { version: unsoldRef.version }),
        counting,
        at,
        session,
      );
      this.assertStatuses(
        [target],
        [TICKET_STATUS.unsold],
        "要改標跳號的不是未售",
      );
      if (
        target.lockedBy !== null ||
        target.location.kind === TICKET_LOCATION_KIND.inTransit
      ) {
        throw statusNotAllowedError("要改標跳號的張被鎖定或在途", [
          String(target._id),
        ]);
      }
      if (handOver.length > 0) {
        await this.ledger.applyTicketEvents(session, { operator }, handOver);
      }
      const takeOver = {
        status: TICKET_STATUS.unsold,
        location: {
          kind: target.location.kind,
          cashPointId: target.location.cashPointId,
        },
        unitCost: target.unitCost,
      };
      const unskip = {
        ticketId: skipped._id,
        expectedVersion: skippedRef.version,
        expectedStatuses: [TICKET_STATUS.skipped],
        type: TICKET_EVENT_TYPE.unskip,
        at,
        ...reason,
      };
      // 跳號那張改回未售、接手配對那張的所在分店:同一家店 → 照操作者的範圍寫;不同 → 跨店寫入(留換店稽核)
      await (skipped.orgId.equals(target.orgId)
        ? this.ledger.applyTicketEvents(session, { operator }, [
            { ...unskip, patch: takeOver },
          ])
        : this.ledger.applyTicketEvents(
            session,
            { operator, crossStoreTenantId: tenantId },
            [{ ...unskip, patch: { ...takeOver, orgId: target.orgId } }],
          ));
      await this.ledger.applyTicketEvents(session, { operator }, [
        {
          ticketId: target._id,
          expectedVersion: target.version,
          expectedStatuses: [TICKET_STATUS.unsold],
          type: TICKET_EVENT_TYPE.skip,
          at,
          patch: { status: TICKET_STATUS.skipped },
          ...reason,
        },
      ]);
    });
    return { count: 2, lossCost: null };
  }

  /**
   * 更正跳號時「要改標跳號的那張」是系統預設帶入的狀態(張數店的已售 / 待查 / 遺失·未對號;7.10):
   * 先和同位置一張未售(配對張,6.2 的條件)互換「狀態 + 位置」,讓那張接手這個狀態,這張變成未售再更正。
   * 不是張數店或不是預設帶入的 → 原樣、不寫。同位置沒有配對張 → `NO_MATCH_PARTNER`。
   */
  private async handOverGuessOf(
    operator: OperatorContext,
    ticket: TicketRecord,
    counting: boolean,
    at: Date,
    session: ClientSession,
  ): Promise<{ target: TicketRecord; events: TicketEventInput[] }> {
    if (!counting || !isGuessed(ticket) || ticket.lockedBy !== null) {
      return { target: ticket, events: [] };
    }
    const pointId = ticket.location.cashPointId ?? null;
    const partners = await this.matching.partnersOf(
      operator,
      ticket.orgId,
      [
        {
          ticket,
          places: [
            {
              locationKind: ticket.location.kind,
              cashPointId: pointId === null ? null : String(pointId),
            },
          ],
        },
      ],
      session,
    );
    const partner = partners.get(String(ticket._id));
    if (partner === undefined) {
      throw validationError(
        "同位置沒有未售的張可以接手系統預設帶入的狀態",
        ["unsold"],
        INVENTORY_REASONS.noMatchPartner,
      );
    }
    return {
      target: afterMatchOf(ticket, partner),
      events: matchEventsOf(ticket, partner, at),
    };
  }

  /**
   * 標跳號(`inventory.mark-skipped`;使用者 10/27 定案 M1):這本還有待標註時,把選的未售張標成跳號
   * (1 ~ 待標註張數;拆本時沒標的,例:整本待查後只尋回幾張就上檯面)。只能標自己範圍內、沒被鎖的未售張;
   * 經帳本整批寫「跳號」事件(條件更新,原因必填,同更正跳號)。
   */
  async markSkips(
    operator: OperatorContext,
    input: MarkLotterySkippedTicketsInput,
  ): Promise<LotteryInventoryActionPayload> {
    const book = await this.view.mustBook(operator, input.bookId);
    const pending = pendingSkipCountOfBook(book);
    if (pending === 0) {
      throw validationError(
        "這本沒有待標註的跳號",
        ["tickets"],
        INVENTORY_REASONS.noPendingSkips,
      );
    }
    const refs = ticketRefsOf(input.tickets);
    if (refs.length === 0 || refs.length > pending) {
      throw validationError(
        `標跳號要 1 到 ${String(pending)} 張`,
        ["tickets"],
        INVENTORY_REASONS.skipCountMismatch,
      );
    }
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.skipCorrectionReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const whole = await this.view.wholeBookReader(operator, book);
    await this.transactions.withTransaction(async (session) => {
      const found = await this.tickets.findMany(
        whole,
        { _id: { $in: refs.map((item) => item.id) }, bookId: book._id },
        { session },
      );
      this.assertFound(refs, found);
      this.assertOperable(operator, found);
      this.assertStatuses(
        found,
        [TICKET_STATUS.unsold],
        "只能把未售的張標成跳號",
      );
      const at = new Date();
      await this.ledger.applyTicketEvents(
        session,
        { operator },
        refs.map((item) => ({
          ticketId: item.id,
          expectedVersion: item.version,
          expectedStatuses: [TICKET_STATUS.unsold],
          type: TICKET_EVENT_TYPE.skip,
          at,
          patch: { status: TICKET_STATUS.skipped },
          ...reason,
        })),
      );
    });
    return { count: refs.length, lossCost: null };
  }

  /**
   * 改成跳號(`inventory.mark-skipped`;2026-12 客戶回饋 M-4):零散本選的「未進貨」張(自己範圍內)改成跳號
   * (「改成跳號」事件,張記 `skippedUnpurchased`:沒進貨過,預計要給本數扣跳號時不扣它),本的迄號往後加
   * 同樣張數(補上的張是未進貨,`LotteryBooksService.extendBook`);待標註張數不變。原因必填,同標跳號。
   */
  async skipNotPurchased(
    operator: OperatorContext,
    input: SkipLotteryNotPurchasedTicketsInput,
  ): Promise<LotteryInventoryActionPayload> {
    const book = await this.view.mustBook(operator, input.bookId);
    const refs = ticketRefsOf(input.tickets);
    if (refs.length === 0) {
      throw validationError("請選要改成跳號的張", ["tickets"]);
    }
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.skipCorrectionReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const whole = await this.view.wholeBookReader(operator, book);
    await this.transactions.withTransaction(async (session) => {
      const found = await this.tickets.findMany(
        whole,
        { _id: { $in: refs.map((item) => item.id) }, bookId: book._id },
        { session },
      );
      this.assertFound(refs, found);
      this.assertOperable(operator, found);
      this.assertStatuses(
        found,
        [TICKET_STATUS.notPurchased],
        "只能把未進貨的張改成跳號",
      );
      const at = new Date();
      await this.ledger.applyTicketEvents(
        session,
        { operator },
        refs.map((item) => ({
          ticketId: item.id,
          expectedVersion: item.version,
          expectedStatuses: [TICKET_STATUS.notPurchased],
          type: TICKET_EVENT_TYPE.notPurchasedSkip,
          at,
          patch: { status: TICKET_STATUS.skipped, skippedUnpurchased: true },
          ...reason,
        })),
      );
      await this.bookService.extendBook(
        session,
        operator,
        book,
        Number(book.lastTicketNo) + refs.length,
        book.orgId,
      );
    });
    return { count: refs.length, lossCost: null };
  }

  /**
   * 尋回(`inventory.recover`):待查 / 遺失的張回到庫存,清掉責任分店。兩種入口:
   *
   * - **刷到實體**(給 `orgId`;店面看板刷到、展開卡片):回到 `orgId` 這家店(刷到的那家店;要是操作者
   *   看得到的**店**,`isVisibleStore`;不是店 → `VALIDATION_FAILED` `RECOVER_TARGET_NOT_STORE`)。
   *   張可能還在別的分店:以帳本的跨店寫入(只准把張移進自己看得到的店)。
   * - **從清單選**(不給 `orgId`;本的詳情、待查·遺失分頁):**不換店**,每張回到自己所在分店的庫存;
   *   張的所在分店要在操作者的可見範圍內,否則 `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED`。
   */
  async recover(
    operator: OperatorContext,
    input: RecoverLotteryTicketsInput,
  ): Promise<LotteryInventoryActionPayload> {
    // 庫存管理的尋回或店面管理的店員尋回(張數店規格 12:「尋回 API 接受 store.recover 或 inventory.recover」)
    const grant = await this.access.grantOf(operator);
    if (
      !grant.has(INVENTORY_PERMISSIONS.recover) &&
      !grant.has(STORE_PERMISSIONS.recover)
    ) {
      throw authError(
        "FORBIDDEN",
        `Missing permission ${INVENTORY_PERMISSIONS.recover} or ${STORE_PERMISSIONS.recover}`,
      );
    }
    const refs = ticketRefsOf(input.tickets);
    const target =
      input.orgId == null
        ? null
        : await this.recoverTargetOf(operator, input.orgId);
    const tenantId = tenantOfOperator(operator)?.tenantId ?? null;
    if (tenantId === null) {
      throw notFoundError("找不到所在租戶");
    }
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.recoverReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const missingStatuses: TicketStatus[] = [
      TICKET_STATUS.investigating,
      TICKET_STATUS.lost,
    ];
    await this.transactions.withTransaction(async (session) => {
      // 張可能在別的分店(反查整個租戶);從清單選的再擋別店的張
      const reader = await tenantBoundaryContext(this.orgs, operator, tenantId);
      const found = await this.tickets.findMany(
        reader,
        { _id: { $in: refs.map((item) => item.id) } },
        { session },
      );
      this.assertFound(refs, found);
      if (target === null) {
        this.assertOperable(operator, found);
      }
      this.assertStatuses(found, missingStatuses, "只有待查或遺失的張能尋回");
      const at = new Date();
      const recovered = refs.map((item) => ({
        ticketId: item.id,
        expectedVersion: item.version,
        expectedStatuses: missingStatuses,
        type: TICKET_EVENT_TYPE.recover,
        at,
        patch: {
          status: TICKET_STATUS.unsold,
          location: { kind: TICKET_LOCATION_KIND.stock, cashPointId: null },
          responsibleOrgId: null,
        },
        ...reason,
      }));
      await (target === null
        ? this.ledger.applyTicketEvents(session, { operator }, recovered)
        : this.ledger.applyTicketEvents(
            session,
            { operator, crossStoreTenantId: tenantId },
            recovered.map((event) => ({
              ...event,
              patch: { ...event.patch, orgId: target },
            })),
          ));
    });
    return { count: refs.length, lossCost: null };
  }

  /**
   * 刷到實體的尋回要回到的店:看得到、是店(沒有下層組織),而且是操作者**正在操作的店**。
   * 依據只用 api 驗得到的東西(看板的分店是網址參數,api 沒有看板的狀態):
   *
   * - 目前組織(`currentOrgId`,登入 / 切換組織時由 api 決定)是店 → 只能回到它
   *   (店長不能把張尋回到別家店,即使他同時屬於別家店)
   * - 目前組織是上層組織(總部、區域)→ 回到他看得到的店,而且要有店面權限 `store.view`
   *   (在看板操作那家店要的同一條權限)
   */
  private async recoverTargetOf(
    operator: OperatorContext,
    id: string,
  ): Promise<Types.ObjectId> {
    const orgId = parseId(id);
    if (orgId === null || !isOrgVisible(operator, orgId)) {
      throw notFoundError("分店不存在");
    }
    // 回到的要是店(規格 7.4「回到刷到的那家店」):沒有下層組織;最上層組織、區域不行
    const tenantOrgs = await this.names.tenantOrgs(operator);
    const target = tenantOrgs.find((org) => org.id.equals(orgId));
    if (target === undefined) {
      throw notFoundError("分店不存在");
    }
    if (!isVisibleStore(operator, target, tenantOrgs)) {
      throw validationError(
        "尋回要回到一家店",
        ["orgId"],
        INVENTORY_REASONS.recoverTargetNotStore,
      );
    }
    const currentId = operator.currentOrgId;
    const current =
      currentId === null
        ? undefined
        : tenantOrgs.find((org) => org.id.equals(currentId));
    if (
      current !== undefined &&
      isVisibleStore(operator, current, tenantOrgs)
    ) {
      if (!current.id.equals(orgId)) {
        throw recoverTargetForbiddenError("只能尋回到你正在操作的店");
      }
      return orgId;
    }
    const grant = await this.access.grantOf(operator);
    if (!grant.has(STORE_PERMISSIONS.view)) {
      throw recoverTargetForbiddenError("沒有店面權限,不能尋回到這家店");
    }
    return orgId;
  }

  /**
   * 報廢的檢查(張數店規格 7.8,兩種店一樣):只能報拆過的本(`firstOpenedAt` ≠ null)在庫存、未售、沒被鎖的張;
   * 檯面上的張請先收回。本一次讀(TX-06)。不合 → `SCRAP_NOT_ALLOWED`(第一個原因與不合的張)。
   */
  private async assertScrappable(
    reader: OperatorContext,
    tickets: readonly TicketRecord[],
    session: ClientSession,
  ): Promise<void> {
    const books = await this.books.findMany(
      reader,
      { _id: { $in: [...new Set(tickets.map((ticket) => ticket.bookId))] } },
      { session, select: "firstOpenedAt" },
    );
    const openedAt = new Map(
      books.map((book) => [String(book._id), book.firstOpenedAt ?? null]),
    );
    const blocked = tickets.flatMap((ticket) => {
      const block = scrapBlockOf({
        status: ticket.status,
        locationKind: ticket.location.kind,
        locked: ticket.lockedBy !== null,
        bookFirstOpenedAt: openedAt.get(String(ticket.bookId)) ?? null,
      });
      return block === null ? [] : [{ id: String(ticket._id), block }];
    });
    const [first] = blocked;
    if (first !== undefined) {
      throw scrapNotAllowedError(
        first.block,
        blocked.map((item) => item.id),
      );
    }
  }

  /**
   * 撤銷報廢(`inventory.scrap`;張數店規格 7.8,兩種店):報廢的張回到未售、位置不變,寫「撤銷報廢」
   * (`scrap_undo`,記成本快照與原因;報表在撤銷的期間扣回報廢損失)。報廢的票不會退回彩券公司,沒有時限。
   * 張的所在分店要在操作者的可見範圍內。回扣回的損失 = 這幾張的單張成本加總(要 `inventory.show-cost`)。
   */
  async undoScrap(
    operator: OperatorContext,
    input: UndoLotteryScrapInput,
  ): Promise<LotteryInventoryActionPayload> {
    const refs = ticketRefsOf(input.tickets);
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.scrapUndoReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const grant = await this.access.grantOf(operator);
    const tenantId = tenantOfOperator(operator)?.tenantId ?? null;
    if (tenantId === null) {
      throw notFoundError("找不到所在租戶");
    }
    let recovered = 0;
    await this.transactions.withTransaction(async (session) => {
      const reader = await tenantBoundaryContext(this.orgs, operator, tenantId);
      const found = await this.tickets.findMany(
        reader,
        { _id: { $in: refs.map((item) => item.id) } },
        { session },
      );
      this.assertFound(refs, found);
      this.assertOperable(operator, found);
      this.assertStatuses(found, [TICKET_STATUS.scrapped], "只能撤銷報廢的張");
      const unitCostOf = new Map(
        found.map((ticket) => [String(ticket._id), ticket.unitCost]),
      );
      const at = new Date();
      await this.ledger.applyTicketEvents(
        session,
        { operator },
        refs.map((item) => ({
          ticketId: item.id,
          expectedVersion: item.version,
          expectedStatuses: [TICKET_STATUS.scrapped],
          type: TICKET_EVENT_TYPE.scrapUndo,
          at,
          cost: unitCostOf.get(String(item.id)) ?? 0,
          patch: { status: TICKET_STATUS.unsold },
          ...reason,
        })),
      );
      recovered = found.reduce((sum, ticket) => sum + ticket.unitCost, 0);
    });
    return {
      count: refs.length,
      lossCost: grant.has(INVENTORY_PERMISSIONS.showCost)
        ? Math.round(recovered)
        : null,
    };
  }

  /**
   * 報廢(`inventory.scrap`):只能報拆過的本在庫存的未售張(破損、污損、受潮;張數店規格 7.8);張的所在分店要在操作者的可見範圍內
   * (別店的張 → `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED`),帳本照操作者自己的範圍寫。
   * 回損失 = 這幾張的單張成本加總(批購成本,四捨五入到元;要 `inventory.show-cost`)。
   */
  async scrap(
    operator: OperatorContext,
    input: ScrapLotteryTicketsInput,
  ): Promise<LotteryInventoryActionPayload> {
    const refs = ticketRefsOf(input.tickets);
    const reason = await this.fieldOptions.assertReason(
      operator,
      LOTTERY_FIELD_CATEGORY_KEYS.scrapReason,
      input,
      LOTTERY_FIELD_CATEGORIES,
    );
    const grant = await this.access.grantOf(operator);
    const tenantId = tenantOfOperator(operator)?.tenantId ?? null;
    if (tenantId === null) {
      throw notFoundError("找不到所在租戶");
    }
    let loss = 0;
    await this.transactions.withTransaction(async (session) => {
      // 反查整個租戶,才分得出「別店的張」(CROSS_STORE_NOT_ALLOWED)與「已被處理」
      const reader = await tenantBoundaryContext(this.orgs, operator, tenantId);
      const found = await this.tickets.findMany(
        reader,
        { _id: { $in: refs.map((item) => item.id) } },
        { session },
      );
      this.assertFound(refs, found);
      this.assertOperable(operator, found);
      this.assertStatuses(found, [TICKET_STATUS.unsold], "只能報廢未售的張");
      await this.assertScrappable(reader, found, session);
      const unitCostOf = new Map(
        found.map((ticket) => [String(ticket._id), ticket.unitCost]),
      );
      const at = new Date();
      await this.ledger.applyTicketEvents(
        session,
        { operator },
        refs.map((item) => ({
          ticketId: item.id,
          expectedVersion: item.version,
          expectedStatuses: [TICKET_STATUS.unsold],
          type: TICKET_EVENT_TYPE.scrap,
          at,
          // 報表的報廢損失讀這個快照(批購成本)
          cost: unitCostOf.get(String(item.id)) ?? 0,
          patch: { status: TICKET_STATUS.scrapped },
          ...reason,
        })),
      );
      loss = found.reduce((sum, ticket) => sum + ticket.unitCost, 0);
    });
    return {
      count: refs.length,
      lossCost: grant.has(INVENTORY_PERMISSIONS.showCost)
        ? Math.round(loss)
        : null,
    };
  }

  /**
   * 能不能操作某一張 = 它的所在分店在操作者的可見範圍內(底座可見範圍;不另寫總部特例)。
   * 別店的張(例:調貨後留在出貨店的張)→ `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED`(`ticketIds` 列出)。
   */
  private assertOperable(
    operator: OperatorContext,
    tickets: readonly TicketRecord[],
  ): void {
    const outside = tickets
      .filter((ticket) => !isOrgVisible(operator, ticket.orgId))
      .map((ticket) => String(ticket._id));
    if (outside.length > 0) {
      throw crossStoreForbiddenError(outside);
    }
  }

  /** 租戶裡讀不到(不存在或已刪除)的張 → `CONFLICT`「已被處理」(與帳本同一個碼)。 */
  private assertFound(
    refs: readonly { id: Types.ObjectId }[],
    found: readonly TicketRecord[],
  ): void {
    const ids = new Set(found.map((ticket) => String(ticket._id)));
    const missing = refs
      .map((item) => String(item.id))
      .filter((id) => !ids.has(id));
    if (missing.length > 0) {
      throw ticketConflictError(missing);
    }
  }

  private assertStatuses(
    tickets: readonly TicketRecord[],
    allowed: readonly TicketStatus[],
    message: string,
  ): void {
    const wrong = tickets
      .filter((ticket) => !allowed.includes(ticket.status))
      .map((ticket) => String(ticket._id));
    if (wrong.length > 0) {
      throw statusNotAllowedError(message, wrong);
    }
  }
}
