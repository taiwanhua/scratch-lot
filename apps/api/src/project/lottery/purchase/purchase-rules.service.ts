import { Injectable, Logger } from "@nestjs/common";
import { type ClientSession, Types } from "mongoose";

import { type StoredValues, formatTemporal } from "@repo/domain/form";
import {
  LAST_TICKET_NO_MAX,
  PURCHASE_FORM_KEY,
  PURCHASE_MODE,
  PURCHASE_MODULE_KEY,
  PURCHASE_PAYMENT_SOURCE,
  PURCHASE_SETTLEMENT_SIDE,
  type PurchaseLineValue,
  TICKET_EVENT_TYPE,
  TICKET_STATUS,
  bookKeyOf,
  duplicateBookKeysOf,
  isScatteredBook,
  purchaseHeaderOf,
  purchaseLinesOf,
  purchasePayableOf,
  purchaseRedemptionRemainderOf,
  purchaseRedemptionsOf,
  scatteredLineProblemOf,
} from "@repo/domain/project/lottery";
import { GAME_STATUS } from "@repo/domain/project/lottery-master-data";

import {
  FormSubmissionsRepository,
  OrgsRepository,
} from "../../../database/base/repositories";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { tenantTimezoneOf } from "../../../database/tenant-timezone";
import { afterCommit } from "../../../database/transaction";
import { WorkflowTasksRepository } from "../../../database/workflow-tasks.repository";
import { RealtimePublisher } from "../../../realtime/realtime-publisher.service";
import type {
  FormEffectContext,
  FormGuardResult,
  LifecycleSubmission,
} from "../../../workflows/workflow-engine/lifecycle/form-lifecycle-registration";
import {
  LotteryDealerContactsRepository,
  LotteryDealersRepository,
  LotteryRelationshipsRepository,
} from "../../database/lottery-dealers/lottery-dealers.repository";
import { LotteryGamesRepository } from "../../database/lottery-games/lottery-games.repository";
import {
  LotteryBooksRepository,
  LotteryTicketEventsRepository,
  LotteryTicketsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import { LotteryPurchaseReceiptsRepository } from "../../database/lottery-purchases/lottery-purchase-receipts.repository";
import { LotteryRequisitionLinesRepository } from "../../database/lottery-requisitions/lottery-requisition-lines.repository";
import { DealerPurchaseDates } from "../dealers/purchase-dates";
import { RedemptionPurchaseLink } from "../redemption/redemption-purchase-link";
import { RequisitionReference } from "../requisition/requisition-reference";
import { SettlementService } from "../settlement/settlement.service";
import { TicketLedgerService } from "../tickets/ticket-ledger.service";
import { PURCHASE_REASONS } from "./purchase-error";

/** 「有效」的進貨單:送出之後、還沒駁回 / 作廢(草稿不算;規格 8 共通「草稿」)。 */
export const PURCHASE_LIVE_STATUSES = [
  "reviewing",
  "returned",
  "withdrawn",
  "completed",
] as const;

/** 待點收(在途):已建立還沒點收完成的進貨單(草稿不算)。 */
export const PURCHASE_OPEN_STATUSES = [
  "reviewing",
  "returned",
  "withdrawn",
] as const;

/** 經銷商 → 關係人的關聯 type(`lottery_relationships`)。 */
const DEALER_CONTACT = "lottery_dealer_lottery_dealer_contact";

export function toObjectId(id: string | null): Types.ObjectId | null {
  return id !== null && Types.ObjectId.isValid(id)
    ? new Types.ObjectId(id)
    : null;
}

/** 已點收的列(比對「已點收的列沒被改」用)。零散列帶這一批的張號、率與金額。 */
interface ReceivedRowFacts {
  rowId: string;
  bookId: Types.ObjectId;
  ticketNos?: string[] | null;
  rate?: number | null;
  amount?: number | null;
}

/** 零散列送出前的三種擋下(`scatteredProblemsOf`)。 */
export type ScatteredProblemKind =
  "whole_exists" | "overlap" | "dealer_mismatch";

/** 一列零散列的問題(新增頁逐列顯示;送出前取第一個擋下)。 */
export interface ScatteredRowProblem {
  rowId: string;
  kind: ScatteredProblemKind;
  /** 重疊的張號 */
  ticketNos: string[];
  /** 重疊的其他有效進貨單單號 */
  serialNos: string[];
  /** 整本已在系統:這本的所在分店 */
  orgId: Types.ObjectId | null;
  /** 甲類不同:這本之前的批購甲類 */
  dealerId: string | null;
}

const SCATTERED_REASONS: Record<ScatteredProblemKind, string> = {
  whole_exists: PURCHASE_REASONS.scatteredWholeExists,
  overlap: PURCHASE_REASONS.scatteredOverlap,
  dealer_mismatch: PURCHASE_REASONS.scatteredDealerMismatch,
};

function problemOf(
  row: PurchaseLineValue,
  kind: ScatteredProblemKind,
  extra: Partial<Omit<ScatteredRowProblem, "rowId" | "kind">> = {},
): ScatteredRowProblem {
  return {
    rowId: row.rowId,
    kind,
    ticketNos: [],
    serialNos: [],
    orgId: null,
    dealerId: null,
    ...extra,
  };
}

/** 其他有效進貨單的單頭(比對零散列用)。 */
interface OtherPurchaseFacts {
  dealerId: string | null;
  serialNos: string[];
}

/** 零散列對其他有效進貨單同一本的一列:整本列或張號重疊 → 重疊;不重疊而甲類不同 → 甲類不同。 */
const againstOtherLine = (
  row: PurchaseLineValue,
  line: PurchaseLineValue,
  other: OtherPurchaseFacts,
  dealerId: string | null,
): ScatteredRowProblem[] => {
  const theirs = new Set(line.ticketNos);
  const hits =
    line.mode === PURCHASE_MODE.whole
      ? row.ticketNos
      : row.ticketNos.filter((no) => theirs.has(no));
  if (hits.length > 0) {
    return [
      problemOf(row, "overlap", {
        ticketNos: hits,
        serialNos: other.serialNos,
      }),
    ];
  }
  return other.dealerId === dealerId
    ? []
    : [problemOf(row, "dealer_mismatch", { dealerId: other.dealerId })];
};

/** 點收紀錄的張號(整本列與舊資料 = 空)。 */
function receiptTicketNosOf(receipt: ReceivedRowFacts): string[] {
  return receipt.ticketNos ?? [];
}

function block(code: string, message: string): FormGuardResult {
  return { code, message };
}

/** 遊戲的事實(明細比對與點收用)。 */
export interface PurchaseGameFacts {
  id: Types.ObjectId;
  gameCode: string;
  name: string;
  status: string;
  ticketsPerBook: number;
  bookPrice: number;
  unitPrice: number;
}

/**
 * 進貨單的規則(專案規格 8.2 掛接點表;正本 `docs/modules/project/purchasing.md`「進貨單」)。
 * `purchase-lifecycle.ts` 的守門與事後動作都委派到這裡(同一個交易、系統身分或按按鈕的人)。
 *
 * - 讀「其他進貨單」「既有的本」「叫貨單」「經銷商」以租戶邊界上下文(問的是整個租戶;反查)
 * - 寫入(收付、叫貨單引用、批購日、本的撤銷)在呼叫端的交易內
 */
@Injectable()
export class PurchaseRules {
  private readonly logger = new Logger(PurchaseRules.name);

  constructor(
    private readonly submissions: FormSubmissionsRepository,
    private readonly orgs: OrgsRepository,
    private readonly games: LotteryGamesRepository,
    private readonly books: LotteryBooksRepository,
    private readonly tickets: LotteryTicketsRepository,
    private readonly events: LotteryTicketEventsRepository,
    private readonly receipts: LotteryPurchaseReceiptsRepository,
    private readonly requisitionLines: LotteryRequisitionLinesRepository,
    private readonly dealers: LotteryDealersRepository,
    private readonly contacts: LotteryDealerContactsRepository,
    private readonly relationships: LotteryRelationshipsRepository,
    private readonly tasks: WorkflowTasksRepository,
    private readonly settlement: SettlementService,
    private readonly requisitions: RequisitionReference,
    private readonly purchaseDates: DealerPurchaseDates,
    private readonly ledger: TicketLedgerService,
    private readonly realtime: RealtimePublisher,
    private readonly redemptions: RedemptionPurchaseLink,
  ) {}

  /** 租戶的系統身分(反查)。 */
  readerOf(tenantId: Types.ObjectId | null): Promise<OperatorContext> {
    return tenantBoundaryContext(this.orgs, null, tenantId);
  }

  /** 明細用到的遊戲(遊戲是全租戶共用的主檔)。 */
  async gamesOf(
    reader: OperatorContext,
    lines: readonly PurchaseLineValue[],
  ): Promise<Map<string, PurchaseGameFacts>> {
    const ids = [...new Set(lines.map((line) => line.gameId))].flatMap((id) => {
      const objectId = toObjectId(id);
      return objectId === null ? [] : [objectId];
    });
    if (ids.length === 0) {
      return new Map();
    }
    const games = await this.games.findMany(
      reader,
      { _id: { $in: ids } },
      {
        select: "gameCode name status ticketsPerBook bookPrice unitPrice",
      },
    );
    return new Map(
      games.map((game) => [
        String(game._id),
        {
          id: game._id,
          gameCode: game.gameCode,
          name: game.name,
          status: game.status,
          ticketsPerBook: game.ticketsPerBook,
          bookPrice: game.bookPrice,
          unitPrice: game.unitPrice,
        },
      ]),
    );
  }

  /** 這張單已點收的列(rowId → 點收)。 */
  async receiptsOf(
    reader: OperatorContext,
    submissionId: Types.ObjectId,
    session?: ClientSession,
  ) {
    return this.receipts.findMany(
      reader,
      { submissionId },
      {
        select:
          "rowId bookId ticketNos rate amount receivedAt receivedBy batchId batchedAt",
        session,
      },
    );
  }

  // ---- 守門 ----

  /**
   * 送出前(規格 8.2):明細有列、格式與遊戲相符、遊戲販售中、本號不重複(這張單 / 其他有效進貨單 /
   * 既有的本)、已點收的列沒被改或刪、叫貨單有效、甲類營業中、受託人、扣款帳戶。
   */
  async beforeSubmit(
    operator: OperatorContext,
    submission: LifecycleSubmission,
    values: StoredValues,
  ): Promise<FormGuardResult> {
    const record = values as Record<string, unknown>;
    const lines = purchaseLinesOf(record);
    if (lines.length === 0) {
      return block(PURCHASE_REASONS.noLines, "Purchase has no lines");
    }
    const reader = await this.readerOf(submission.tenantId);
    const games = await this.gamesOf(reader, lines);
    const received = await this.receiptsOf(reader, submission._id);
    // 已點收的列以點收時建的本比對(`receivedRowsChanged`),不再和遊戲現在的張數 / 整本金額 / 販售狀態比:
    // 點收後遊戲改過(或停售)時,退回修改沒點收的列照樣送得出去
    const receivedRowIds = new Set(received.map((receipt) => receipt.rowId));
    const lineProblem = this.lineProblemOf(
      lines.filter((line) => !receivedRowIds.has(line.rowId)),
      games,
    );
    if (lineProblem !== null) {
      return lineProblem;
    }
    const changed = await this.receivedRowsChanged(reader, lines, received);
    if (changed) {
      return block(
        PURCHASE_REASONS.receivedRowChanged,
        "Received rows cannot be changed or removed",
      );
    }
    if (
      await this.receivedHeaderChanged(
        reader,
        submission._id,
        purchaseHeaderOf(record),
        received.map((receipt) => receipt.bookId),
      )
    ) {
      return block(
        PURCHASE_REASONS.receivedHeaderChanged,
        "Dealer and purchase date cannot change after books are received",
      );
    }
    const codeOf = (gameId: string) => games.get(gameId)?.gameCode;
    if (duplicateBookKeysOf(lines, codeOf).length > 0) {
      return block(PURCHASE_REASONS.bookDuplicate, "Duplicate book numbers");
    }
    // 整本列:本號不能在任何地方出現過;零散列另依張號比對(`scatteredProblemOf`)
    const keys = lines.flatMap((line) => {
      const code = codeOf(line.gameId);
      return code === undefined ||
        line.bookNo === null ||
        line.mode === PURCHASE_MODE.scattered
        ? []
        : [bookKeyOf(code, line.bookNo)];
    });
    if (
      await this.isBookTaken(
        reader,
        submission._id,
        keys,
        games,
        received.map((receipt) => receipt.bookId),
      )
    ) {
      return block(
        PURCHASE_REASONS.bookDuplicate,
        "Book numbers are used by another purchase or an existing book",
      );
    }
    const [scatteredProblem] = await this.scatteredProblemsOf(reader, {
      submissionId: submission._id,
      dealerId: purchaseHeaderOf(record).dealerId,
      lines: lines.filter((line) => !receivedRowIds.has(line.rowId)),
      games,
    });
    if (scatteredProblem !== undefined) {
      return block(
        SCATTERED_REASONS[scatteredProblem.kind],
        `Scattered line ${scatteredProblem.rowId}: ${scatteredProblem.kind}`,
      );
    }
    const headerProblem = await this.headerProblemOf(
      operator,
      submission,
      record,
    );
    if (headerProblem !== null) {
      return headerProblem;
    }
    const redemptionProblem = await this.redemptions.problemOf(
      { tenantId: submission.tenantId, submissionId: submission._id },
      purchaseHeaderOf(record).branchId,
      purchaseRedemptionsOf(record),
    );
    return redemptionProblem === null
      ? null
      : block(PURCHASE_REASONS.redemptionInvalid, redemptionProblem);
  }

  /** 核准前:還有沒點收的列 → 擋下。 */
  async beforeApprove(
    submission: LifecycleSubmission,
  ): Promise<FormGuardResult> {
    const reader = await this.readerOf(submission.tenantId);
    const lines = purchaseLinesOf(submission.values);
    const receipts = await this.receiptsOf(reader, submission._id);
    const received = new Set(receipts.map((receipt) => receipt.rowId));
    return lines.every((line) => received.has(line.rowId))
      ? null
      : block(PURCHASE_REASONS.unreceivedRows, "Some rows are not received");
  }

  /** 駁回前 / 刪除前:已有點收 → 擋下。 */
  async withoutReceipts(
    submission: LifecycleSubmission,
  ): Promise<FormGuardResult> {
    const reader = await this.readerOf(submission.tenantId);
    const found = await this.receipts.findOne(
      reader,
      { submissionId: submission._id },
      { select: "_id" },
    );
    return found === null
      ? null
      : block(PURCHASE_REASONS.hasReceipts, "Purchase has received books");
  }

  /**
   * 作廢前:任何一張已售、已調出或已拆本 → 擋下。點收之後除了「進貨」以外有任何張數事件(拆本、售出、
   * 調出、移櫃、跳號、報廢……)或被單據鎖定(調貨中),就不是原封不動的進貨。零散列只看**這張單進的張**
   * (同一本別批進的張被賣了不擋;P12 / L-4);那些張之前被別張作廢過的「進貨作廢」不算動過。
   */
  async beforeVoid(submission: LifecycleSubmission): Promise<FormGuardResult> {
    const reader = await this.readerOf(submission.tenantId);
    const receipts = await this.receiptsOf(reader, submission._id);
    if (receipts.length === 0) {
      return null;
    }
    const wholeBookIds = receipts
      .filter((receipt) => receiptTicketNosOf(receipt).length === 0)
      .map((receipt) => receipt.bookId);
    const scatteredTicketIds = await this.scatteredTicketIdsOf(
      reader,
      receipts,
    );
    const scope = [
      { bookId: { $in: wholeBookIds } },
      { _id: { $in: scatteredTicketIds } },
    ];
    const moved = await this.events.findOne(
      reader,
      {
        $or: [
          { bookId: { $in: wholeBookIds } },
          { ticketId: { $in: scatteredTicketIds } },
        ],
        type: {
          $nin: [TICKET_EVENT_TYPE.purchase, TICKET_EVENT_TYPE.purchaseVoid],
        },
      },
      { select: "_id" },
    );
    const locked =
      moved === null
        ? await this.tickets.findOne(
            reader,
            { $or: scope, lockedBy: { $ne: null } },
            { select: "_id" },
          )
        : null;
    return moved === null && locked === null
      ? null
      : block(
          PURCHASE_REASONS.booksInUse,
          "Some tickets are sold, transferred or opened",
        );
  }

  // ---- 事後動作 ----

  /**
   * 送出後:第一次送出自動記「進貨支出」= 扣款金額(0 元也記一筆,規格 8.2 / 9 驗算 ⑤);
   * 重新送出不自動調整(結算區塊顯示待付 / 待退)。甲類批購日重算;叫貨單 → 已進貨(換了叫貨單的,舊的回到待購買)。
   */
  async onSubmitted(context: FormEffectContext): Promise<void> {
    const submission = await this.submissionOf(context);
    const values = submission.values as Record<string, unknown>;
    const header = purchaseHeaderOf(values);
    if (
      context.revision === 1 &&
      header.paymentSource === PURCHASE_PAYMENT_SOURCE.vault
    ) {
      await this.recordVaultPayment(context, submission, values, header);
    } else if (context.revision === 1) {
      const accountId = toObjectId(header.accountId);
      if (accountId !== null) {
        await this.settlement.recordAutomatic(context.session, {
          operator: context.operator,
          moduleKey: PURCHASE_MODULE_KEY,
          submission: {
            _id: submission._id,
            orgId: submission.orgId,
            tenantId: submission.tenantId,
            moduleKey: submission.moduleKey,
            status: submission.status,
            revision: submission.revision,
            values: submission.values,
            submittedAt: submission.submittedAt ?? null,
            serialNo: submission.serialNo ?? null,
          },
          side: PURCHASE_SETTLEMENT_SIDE,
          button: "out",
          accountId,
          amount: purchasePayableOf(values),
          note: await this.purchaseDateNoteOf(context, header.purchaseDate),
        });
        // 兌獎剩餘 > 0 → 同時記銀行「兌獎入帳」(指回這張單、不算待結清)
        const remainder = purchaseRedemptionRemainderOf(values);
        if (remainder > 0) {
          await this.settlement.recordAutomatic(context.session, {
            operator: context.operator,
            moduleKey: PURCHASE_MODULE_KEY,
            submission: {
              _id: submission._id,
              orgId: submission.orgId,
              tenantId: submission.tenantId,
              moduleKey: submission.moduleKey,
              status: submission.status,
              revision: submission.revision,
              values: submission.values,
              submittedAt: submission.submittedAt ?? null,
              serialNo: submission.serialNo ?? null,
            },
            side: PURCHASE_SETTLEMENT_SIDE,
            button: "in",
            accountId,
            amount: remainder,
            note: await this.purchaseDateNoteOf(context, header.purchaseDate),
            redemptionIncome: true,
          });
        }
      }
    }
    // 勾選的兌獎紀錄 → 已送兌(每次送出都對齊這一版勾的)
    await this.redemptions.markSent(
      context.session,
      { tenantId: context.tenantId, submissionId: context.submissionId },
      purchaseRedemptionsOf(values),
    );
    await this.recomputeDealer(context, header.dealerId);
    await this.referenceRequisition(context, header.requisitionNo);
    this.publishBadgeAfterCommit(context);
  }

  /**
   * 扣款來源 = 進貨分店的小金庫(規格 8.2,2026-12-06):第一次送出時從小金庫記「進貨支出」= 扣款金額
   * (不能超過小金庫能拿的錢,不夠 → `AMOUNT_EXCEEDS_VAULT`、整張單送不出去;0 不寫),
   * 兌獎剩餘 > 0 → 「兌獎入帳」進小金庫(指回這張單、不算待結清)。
   */
  private async recordVaultPayment(
    context: FormEffectContext,
    submission: Awaited<ReturnType<PurchaseRules["submissionOf"]>>,
    values: Record<string, unknown>,
    header: ReturnType<typeof purchaseHeaderOf>,
  ): Promise<void> {
    const document = {
      _id: submission._id,
      orgId: submission.orgId,
      tenantId: submission.tenantId,
      moduleKey: submission.moduleKey,
      status: submission.status,
      revision: submission.revision,
      values: submission.values,
      submittedAt: submission.submittedAt ?? null,
      serialNo: submission.serialNo ?? null,
    };
    const note = await this.purchaseDateNoteOf(context, header.purchaseDate);
    await this.settlement.recordAutomaticVault(context.session, {
      operator: context.operator,
      moduleKey: PURCHASE_MODULE_KEY,
      submission: document,
      side: PURCHASE_SETTLEMENT_SIDE,
      amount: purchasePayableOf(values),
      note,
    });
    const remainder = purchaseRedemptionRemainderOf(values);
    if (remainder > 0) {
      await this.settlement.recordAutomaticVault(context.session, {
        operator: context.operator,
        moduleKey: PURCHASE_MODULE_KEY,
        submission: document,
        side: PURCHASE_SETTLEMENT_SIDE,
        amount: remainder,
        note,
        redemptionIncome: true,
      });
    }
  }

  /** 駁回後:甲類日期重算;叫貨單回到待購買(駁回的單不是有效的進貨單)。 */
  async onRejected(context: FormEffectContext): Promise<void> {
    const submission = await this.submissionOf(context);
    const header = purchaseHeaderOf(submission.values);
    await this.recomputeDealer(context, header.dealerId);
    await this.releaseRequisitions(context);
    await this.releaseRedemptions(context);
    this.publishBadgeAfterCommit(context);
  }

  /**
   * 作廢後:甲類日期重算;點收過的本 → 已撤銷,每張寫「進貨作廢」事件;叫貨單回到待購買。
   */
  async onVoided(context: FormEffectContext): Promise<void> {
    const submission = await this.submissionOf(context);
    const header = purchaseHeaderOf(submission.values);
    await this.recomputeDealer(context, header.dealerId);
    await this.revokeBooks(context);
    await this.releaseRequisitions(context);
    await this.releaseRedemptions(context);
    this.publishBadgeAfterCommit(context);
  }

  /** 撤回、退回:勾選的兌獎紀錄回到「店內持有」(規格 8.2);側欄信號。 */
  async onReleased(context: FormEffectContext): Promise<void> {
    await this.releaseRedemptions(context);
    this.publishBadgeAfterCommit(context);
  }

  /** 點收關卡任務結束(核准、退回、撤回):對那個任務的審核者送側欄信號。 */
  onTaskEnded(context: FormEffectContext): void {
    this.publishBadgeAfterCommit(context);
  }

  // ---- 內部 ----

  /** 自動記帳的備註「批購日 2026-10-13」(租戶時區的日期)。 */
  private async purchaseDateNoteOf(
    context: FormEffectContext,
    purchaseDate: Date | null,
  ): Promise<string | null> {
    if (purchaseDate === null) {
      return null;
    }
    const timezone = await tenantTimezoneOf(
      this.orgs,
      context.operator,
      context.tenantId,
    );
    return `批購日 ${formatTemporal(purchaseDate, { type: "date", timezone })}`;
  }

  private async submissionOf(context: FormEffectContext) {
    const submission = await this.submissions.findById(
      context.operator,
      context.submissionId,
      { session: context.session },
    );
    if (!submission) {
      throw new Error(`進貨單 ${String(context.submissionId)} 讀不到`);
    }
    return submission;
  }

  private lineProblemOf(
    lines: readonly PurchaseLineValue[],
    games: ReadonlyMap<string, PurchaseGameFacts>,
  ): FormGuardResult {
    for (const line of lines) {
      const game = games.get(line.gameId);
      if (game?.status !== GAME_STATUS.onSale) {
        return block(
          PURCHASE_REASONS.gameDiscontinued,
          "Purchase has discontinued games",
        );
      }
      const isRateValid =
        Number.isInteger(line.rate) && line.rate >= 0 && line.rate <= 100;
      if (line.mode === PURCHASE_MODE.scattered) {
        if (
          line.bookNo === null ||
          !isRateValid ||
          scatteredLineProblemOf(line, game) !== null
        ) {
          return block(
            PURCHASE_REASONS.lineInvalid,
            `Line ${line.rowId} does not match its game`,
          );
        }
        continue;
      }
      const isValid =
        line.bookNo !== null &&
        Number.isInteger(line.lastTicketNo) &&
        line.lastTicketNo >= game.ticketsPerBook &&
        line.lastTicketNo <= LAST_TICKET_NO_MAX &&
        line.tickets === game.ticketsPerBook &&
        line.bookPrice === game.bookPrice &&
        isRateValid;
      if (!isValid) {
        return block(
          PURCHASE_REASONS.lineInvalid,
          `Line ${line.rowId} does not match its game`,
        );
      }
    }
    return null;
  }

  /**
   * 已點收的列:還在、而且遊戲 / 本號 / 最後張號 / 批購金額率 / 成本和點收時建的本相同。零散列的本可能是
   * 別張進貨單先建的(快照是第一批),改和這張單自己的點收紀錄比(張號、率、金額;H-2)。
   */
  private async receivedRowsChanged(
    reader: OperatorContext,
    lines: readonly PurchaseLineValue[],
    received: readonly ReceivedRowFacts[],
  ): Promise<boolean> {
    if (received.length === 0) {
      return false;
    }
    const books = await this.books.findMany(
      reader,
      { _id: { $in: received.map((receipt) => receipt.bookId) } },
      { select: "gameId bookNo lastTicketNo rate cost" },
    );
    const bookOf = new Map(books.map((book) => [String(book._id), book]));
    const lineOf = new Map(lines.map((line) => [line.rowId, line]));
    return received.some((receipt) => {
      const line = lineOf.get(receipt.rowId);
      const book = bookOf.get(String(receipt.bookId));
      if (
        line === undefined ||
        book === undefined ||
        String(book.gameId) !== line.gameId ||
        book.bookNo !== line.bookNo
      ) {
        return true;
      }
      const ticketNos = receipt.ticketNos ?? [];
      if (ticketNos.length > 0) {
        return (
          line.mode !== PURCHASE_MODE.scattered ||
          line.ticketNos.join(",") !== ticketNos.join(",") ||
          receipt.rate !== Math.round(line.rate) ||
          receipt.amount !== Math.round(line.amount)
        );
      }
      return (
        line.mode !== PURCHASE_MODE.whole ||
        Number(book.lastTicketNo) !== line.lastTicketNo ||
        book.rate !== Math.round(line.rate) ||
        book.cost !== Math.round(line.amount)
      );
    });
  }

  /**
   * 有已點收的本時,單頭的批購甲類與批購日期要和點收時寫在本上的進貨快照相同(`purchaseDealerId`、
   * `purchasedAt`):本上的快照只在建本時寫一次,退回後改了單頭兩邊會對不上(2026-12 客戶回饋:
   * 進貨的本不開放改批購甲類,以進貨單為準)。零散本的快照是第一批:別張單先建的本只比甲類
   * (同一本要同一位甲類),批購日期以那張單為準、不比。
   */
  private async receivedHeaderChanged(
    reader: OperatorContext,
    submissionId: Types.ObjectId,
    header: ReturnType<typeof purchaseHeaderOf>,
    bookIds: readonly Types.ObjectId[],
  ): Promise<boolean> {
    if (bookIds.length === 0) {
      return false;
    }
    const books = await this.books.findMany(
      reader,
      { _id: { $in: [...bookIds] } },
      { select: "purchaseDealerId purchasedAt purchaseSubmissionId" },
    );
    const dealerId = header.dealerId ?? null;
    const dateMs = header.purchaseDate?.getTime() ?? null;
    return books.some(
      (book) =>
        (book.purchaseDealerId === null
          ? null
          : String(book.purchaseDealerId)) !== dealerId ||
        (book.purchaseSubmissionId?.equals(submissionId) === true &&
          (book.purchasedAt?.getTime() ?? null) !== dateMs),
    );
  }

  /** 本號已在其他有效進貨單上,或已有這本(這張單自己點收建的本不算)。 */
  private async isBookTaken(
    reader: OperatorContext,
    submissionId: Types.ObjectId,
    keys: readonly string[],
    games: ReadonlyMap<string, PurchaseGameFacts>,
    ownBookIds: readonly Types.ObjectId[],
  ): Promise<boolean> {
    if (keys.length === 0) {
      return false;
    }
    const existing = await this.books.findOne(
      reader,
      {
        bookKey: { $in: [...keys] },
        _id: { $nin: [...ownBookIds] },
      },
      { select: "_id" },
    );
    if (existing !== null) {
      return true;
    }
    const wanted = new Set(keys);
    const bookNos = keys.map((key) => key.slice(key.indexOf("-") + 1));
    const others = await this.submissions.findMany(
      reader,
      {
        _id: { $ne: submissionId },
        moduleKey: PURCHASE_MODULE_KEY,
        formKey: PURCHASE_FORM_KEY,
        status: { $in: [...PURCHASE_LIVE_STATUSES] },
        "values.lines.book_no": { $in: bookNos },
      },
      { select: "values" },
    );
    if (others.length === 0) {
      return false;
    }
    const otherLines = others.flatMap((other) =>
      purchaseLinesOf(other.values as Record<string, unknown>),
    );
    const otherGames = await this.gamesOf(reader, otherLines);
    for (const [id, game] of games) {
      otherGames.set(id, game);
    }
    return otherLines.some((line) => {
      const code = otherGames.get(line.gameId)?.gameCode;
      return (
        code !== undefined &&
        line.bookNo !== null &&
        wanted.has(bookKeyOf(code, line.bookNo))
      );
    });
  }

  /**
   * 零散列(還沒點收的)送出前的三種擋下(2026-12 客戶回饋 P8;Figma PU-05-3;新增頁加列時以
   * `lotteryPurchaseScatteredChecks` 先查一次,送出前再驗),逐列回:
   *
   * - `whole_exists`:這本已整本在系統裡(本存在、沒有未進貨的張;作廢撤銷的本也算)→ `PURCHASE_SCATTERED_WHOLE_EXISTS`
   * - `overlap`:張號和系統裡已進貨的張、或其他有效進貨單同一本的列重疊(整本列算全部重疊)→ `PURCHASE_SCATTERED_OVERLAP`
   * - `dealer_mismatch`:這本之前由別位甲類進貨(本上的快照 / 其他有效進貨單)→ `PURCHASE_SCATTERED_DEALER_MISMATCH`
   */
  async scatteredProblemsOf(
    reader: OperatorContext,
    input: {
      submissionId: Types.ObjectId | null;
      dealerId: string | null;
      lines: readonly PurchaseLineValue[];
      games: ReadonlyMap<string, PurchaseGameFacts>;
    },
  ): Promise<ScatteredRowProblem[]> {
    const wanted = new Map<string, PurchaseLineValue[]>();
    for (const line of input.lines) {
      const code = input.games.get(line.gameId)?.gameCode;
      if (
        line.mode === PURCHASE_MODE.scattered &&
        code !== undefined &&
        line.bookNo !== null
      ) {
        const key = bookKeyOf(code, line.bookNo);
        wanted.set(key, [...(wanted.get(key) ?? []), line]);
      }
    }
    if (wanted.size === 0) {
      return [];
    }
    const existing = await this.existingScatteredProblemsOf(
      reader,
      wanted,
      input.dealerId,
    );
    // 整本已在系統的列不再列其他單的重疊(同一件事)
    const whole = new Set(
      existing
        .filter((problem) => problem.kind === "whole_exists")
        .map((problem) => problem.rowId),
    );
    const others = await this.otherPurchasesScatteredProblemsOf(
      reader,
      wanted,
      input,
    );
    return [
      ...existing,
      ...others.filter((problem) => !whole.has(problem.rowId)),
    ];
  }

  /** 零散列對系統裡已有的本:整本已在系統、甲類不同、張號重疊。 */
  private async existingScatteredProblemsOf(
    reader: OperatorContext,
    wanted: ReadonlyMap<string, readonly PurchaseLineValue[]>,
    dealerId: string | null,
  ): Promise<ScatteredRowProblem[]> {
    const books = await this.books.findMany(
      reader,
      { bookKey: { $in: [...wanted.keys()] } },
      { select: "_id orgId bookKey status purchaseDealerId ticketCounts" },
    );
    const problems: ScatteredRowProblem[] = [];
    for (const book of books) {
      const rows = wanted.get(book.bookKey) ?? [];
      if (book.status === "revoked" || !isScatteredBook(book.ticketCounts)) {
        problems.push(
          ...rows.map((row) =>
            problemOf(row, "whole_exists", { orgId: book.orgId }),
          ),
        );
        continue;
      }
      const bookDealer =
        book.purchaseDealerId === null ? null : String(book.purchaseDealerId);
      if (bookDealer !== dealerId) {
        problems.push(
          ...rows.map((row) =>
            problemOf(row, "dealer_mismatch", { dealerId: bookDealer }),
          ),
        );
        continue;
      }
      const taken = await this.tickets.findMany(
        reader,
        {
          bookId: book._id,
          ticketNo: { $in: rows.flatMap((row) => row.ticketNos) },
          status: { $ne: TICKET_STATUS.notPurchased },
        },
        { select: "ticketNo" },
      );
      const takenNos = new Set(taken.map((ticket) => ticket.ticketNo));
      for (const row of rows) {
        const hits = row.ticketNos.filter((no) => takenNos.has(no));
        if (hits.length > 0) {
          problems.push(problemOf(row, "overlap", { ticketNos: hits }));
        }
      }
    }
    return problems;
  }

  /** 零散列對其他有效進貨單同一本的列:整本列或張號重疊 → 重疊(帶單號);甲類不同 → 擋下。 */
  private async otherPurchasesScatteredProblemsOf(
    reader: OperatorContext,
    wanted: ReadonlyMap<string, readonly PurchaseLineValue[]>,
    input: {
      submissionId: Types.ObjectId | null;
      dealerId: string | null;
    },
  ): Promise<ScatteredRowProblem[]> {
    const bookNos = [...wanted.keys()].map((key) =>
      key.slice(key.indexOf("-") + 1),
    );
    const others = await this.submissions.findMany(
      reader,
      {
        ...(input.submissionId === null
          ? {}
          : { _id: { $ne: input.submissionId } }),
        moduleKey: PURCHASE_MODULE_KEY,
        formKey: PURCHASE_FORM_KEY,
        status: { $in: [...PURCHASE_LIVE_STATUSES] },
        "values.lines.book_no": { $in: bookNos },
      },
      { select: "values serialNo" },
    );
    const problems: ScatteredRowProblem[] = [];
    for (const other of others) {
      const values = other.values as Record<string, unknown>;
      const otherLines = purchaseLinesOf(values);
      const otherGames = await this.gamesOf(reader, otherLines);
      const facts: OtherPurchaseFacts = {
        dealerId: purchaseHeaderOf(values).dealerId,
        serialNos: other.serialNo == null ? [] : [other.serialNo],
      };
      for (const line of otherLines) {
        const code = otherGames.get(line.gameId)?.gameCode;
        const mine =
          code === undefined || line.bookNo === null
            ? []
            : (wanted.get(bookKeyOf(code, line.bookNo)) ?? []);
        problems.push(
          ...mine.flatMap((row) =>
            againstOtherLine(row, line, facts, input.dealerId),
          ),
        );
      }
    }
    return problems;
  }

  private async headerProblemOf(
    operator: OperatorContext,
    submission: LifecycleSubmission,
    values: Record<string, unknown>,
  ): Promise<FormGuardResult> {
    const header = purchaseHeaderOf(values);
    const tenantId = submission.tenantId;
    const reader = await this.readerOf(tenantId);
    const branchId = toObjectId(header.branchId);
    if (branchId === null) {
      return block(PURCHASE_REASONS.accountInvalid, "Branch is required");
    }
    if (header.requisitionNo !== null) {
      const rows = await this.requisitionLines.findMany(
        reader,
        { tenantId, serialNo: header.requisitionNo },
        { select: "requisitionId orgId voidedAt referencedBy" },
      );
      const requisitionIds = new Set(
        rows.map((row) => String(row.requisitionId)),
      );
      const isUsable =
        requisitionIds.size === 1 &&
        rows.every(
          (row) =>
            row.orgId.equals(branchId) &&
            row.voidedAt === null &&
            (row.referencedBy === null ||
              row.referencedBy.submissionId.equals(submission._id)),
        );
      if (!isUsable) {
        return block(
          PURCHASE_REASONS.requisitionInvalid,
          "Requisition is not a pending requisition of this branch",
        );
      }
    }
    const dealerId = toObjectId(header.dealerId);
    const dealer =
      dealerId === null
        ? null
        : await this.dealers.findOne(
            reader,
            { _id: dealerId, tenantId },
            { select: "type status" },
          );
    if (dealer?.type !== "a" || dealer.status !== "active") {
      return block(
        PURCHASE_REASONS.dealerInvalid,
        "Dealer must be an active class A dealer",
      );
    }
    if (!header.selfPurchase) {
      const trusteeId = toObjectId(header.trusteeId);
      const isTrustee =
        trusteeId !== null &&
        dealerId !== null &&
        (await this.isActiveTrustee(reader, tenantId, dealerId, trusteeId));
      if (!isTrustee) {
        return block(
          PURCHASE_REASONS.trusteeInvalid,
          "Trustee must be an active trustee of the dealer",
        );
      }
    }
    // 扣款來源 = 小金庫:不用帳戶;小金庫夠不夠在送出的事後動作同一個交易裡守(`recordVaultPayment`)
    if (header.paymentSource === PURCHASE_PAYMENT_SOURCE.vault) {
      return null;
    }
    const accountId = toObjectId(header.accountId);
    const isUsable =
      accountId !== null &&
      (await this.settlement.isAccountUsable(
        tenantId,
        accountId,
        branchId,
        operator,
      ));
    return isUsable
      ? null
      : block(
          PURCHASE_REASONS.accountInvalid,
          "Account must be active and used by the branch",
        );
  }

  private async isActiveTrustee(
    reader: OperatorContext,
    tenantId: Types.ObjectId | null,
    dealerId: Types.ObjectId,
    trusteeId: Types.ObjectId,
  ): Promise<boolean> {
    const contact = await this.contacts.findOne(
      reader,
      { _id: trusteeId, tenantId },
      { select: "status roles" },
    );
    if (contact?.status !== "active" || !contact.roles.includes("trustee")) {
      return false;
    }
    const link = await this.relationships.findOne(
      reader,
      {
        tenantId,
        type: DEALER_CONTACT,
        firstId: dealerId,
        secondId: trusteeId,
        "meta.role": "trustee",
      },
      { select: "_id" },
    );
    return link !== null;
  }

  private async recomputeDealer(
    context: FormEffectContext,
    dealerIdText: string | null,
  ): Promise<void> {
    const dealerId = toObjectId(dealerIdText);
    if (dealerId !== null) {
      await this.purchaseDates.recomputeDealerPurchaseDates(
        context.session,
        context.tenantId,
        dealerId,
        // 修改者 = 送出 / 駁回 / 作廢這張進貨單的人(沒有登入主體 = 系統身分)
        context.actorId,
      );
    }
  }

  /** 叫貨單 → 已進貨;這張單之前引用的其他叫貨單(退回後改了叫貨單)回到待購買。 */
  private async referenceRequisition(
    context: FormEffectContext,
    requisitionNo: string | null,
  ): Promise<void> {
    const tenantId = context.tenantId;
    if (tenantId === null) {
      return;
    }
    const requisitionId = await this.requisitionIdOf(tenantId, requisitionNo);
    await this.releaseRequisitions(context, requisitionId);
    if (requisitionId !== null) {
      await this.requisitions.markRequisitionReferenced(context.session, {
        tenantId,
        requisitionId,
        type: "purchase",
        submissionId: context.submissionId,
      });
    }
  }

  /** 叫貨單單號 → 叫貨單 id(叫貨明細副本的單號快照);沒填 / 找不到 → null。 */
  async requisitionIdOf(
    tenantId: Types.ObjectId | null,
    requisitionNo: string | null,
  ): Promise<Types.ObjectId | null> {
    if (requisitionNo === null) {
      return null;
    }
    const reader = await this.readerOf(tenantId);
    const row = await this.requisitionLines.findOne(
      reader,
      { tenantId, serialNo: requisitionNo },
      { select: "requisitionId" },
    );
    return row?.requisitionId ?? null;
  }

  /** 這張單引用的叫貨單(`keep` 以外)回到待購買。 */
  private async releaseRequisitions(
    context: FormEffectContext,
    keep: Types.ObjectId | null = null,
  ): Promise<void> {
    const tenantId = context.tenantId;
    if (tenantId === null) {
      return;
    }
    const reader = await this.readerOf(tenantId);
    const referenced = await this.requisitionLines.findMany(
      reader,
      { tenantId, "referencedBy.submissionId": context.submissionId },
      { select: "requisitionId", session: context.session },
    );
    const ids = new Map(
      referenced.map((row) => [String(row.requisitionId), row.requisitionId]),
    );
    await this.requisitions.unmarkRequisitionsReferenced(
      context.session,
      tenantId,
      [...ids.values()].filter(
        (requisitionId) => keep?.equals(requisitionId) !== true,
      ),
    );
  }

  /** 這張單勾的兌獎紀錄回到「店內持有」(撤回 / 退回 / 駁回 / 作廢)。 */
  private async releaseRedemptions(context: FormEffectContext): Promise<void> {
    await this.redemptions.release(context.session, {
      tenantId: context.tenantId,
      submissionId: context.submissionId,
    });
  }

  /** 零散列點收的張(這張單進的那幾張)。 */
  private async scatteredTicketIdsOf(
    reader: OperatorContext,
    receipts: readonly ReceivedRowFacts[],
    session?: ClientSession,
  ): Promise<Types.ObjectId[]> {
    const scattered = receipts.filter(
      (receipt) => receiptTicketNosOf(receipt).length > 0,
    );
    if (scattered.length === 0) {
      return [];
    }
    const tickets = await this.tickets.findMany(
      reader,
      {
        $or: scattered.map((receipt) => ({
          bookId: receipt.bookId,
          ticketNo: { $in: receiptTicketNosOf(receipt) },
        })),
      },
      { select: "_id", session },
    );
    return tickets.map((ticket) => ticket._id);
  }

  /**
   * 作廢後的本:整本列點收的本 → 已撤銷,每張寫「進貨作廢」事件(狀態與位置不變,報表與時間軸看得到)。
   * 零散列只把這張單進的張改回「未進貨」(寫「進貨作廢」事件,P12 / L-4,`revertScattered`)。
   */
  private async revokeBooks(context: FormEffectContext): Promise<void> {
    const tenantId = context.tenantId;
    if (tenantId === null) {
      return;
    }
    const reader = await this.readerOf(tenantId);
    const receipts = await this.receiptsOf(
      reader,
      context.submissionId,
      context.session,
    );
    await this.revertScattered(context, reader, tenantId, receipts);
    const bookIds = receipts
      .filter((receipt) => receiptTicketNosOf(receipt).length === 0)
      .map((receipt) => receipt.bookId);
    if (bookIds.length === 0) {
      return;
    }
    const tickets = await this.tickets.findMany(
      reader,
      { bookId: { $in: bookIds } },
      { select: "_id version status", session: context.session },
    );
    await this.ledger.applyTicketEvents(
      context.session,
      { operator: null, crossStoreTenantId: tenantId },
      tickets.map((ticket) => ({
        ticketId: ticket._id,
        expectedVersion: ticket.version,
        type: TICKET_EVENT_TYPE.purchaseVoid,
        patch: {},
        refType: "purchase",
        refId: context.submissionId,
        reasonKey: context.voidReason?.reasonKey ?? null,
        reasonNote: context.voidReason?.reasonNote ?? null,
      })),
    );
    await this.books.updateMany(
      reader,
      { _id: { $in: bookIds } },
      { $set: { status: "revoked" } },
      { session: context.session },
    );
  }

  /**
   * 作廢零散進貨(P12 / L-4):這張單進的張 → 未進貨(「進貨作廢」事件,帶作廢原因)。之後:
   *
   * - 整本都回到未進貨(沒有別批進的張、也沒有「改成跳號」的張)→ 本撤銷並刪除(連同張),**本號釋出**,
   *   之後可以再整本或零散進貨
   * - 還有別批:本上的進貨快照是這張單時,改成剩下最早的那一批(率、成本、批購日、進貨單、甲類;H-2)
   */
  private async revertScattered(
    context: FormEffectContext,
    reader: OperatorContext,
    tenantId: Types.ObjectId,
    receipts: readonly ReceivedRowFacts[],
  ): Promise<void> {
    const ticketIds = await this.scatteredTicketIdsOf(
      reader,
      receipts,
      context.session,
    );
    if (ticketIds.length === 0) {
      return;
    }
    const tickets = await this.tickets.findMany(
      reader,
      { _id: { $in: ticketIds } },
      { select: "_id version", session: context.session },
    );
    await this.ledger.applyTicketEvents(
      context.session,
      { operator: null, crossStoreTenantId: tenantId },
      tickets.map((ticket) => ({
        ticketId: ticket._id,
        expectedVersion: ticket.version,
        type: TICKET_EVENT_TYPE.purchaseVoid,
        patch: { status: TICKET_STATUS.notPurchased },
        refType: "purchase",
        refId: context.submissionId,
        reasonKey: context.voidReason?.reasonKey ?? null,
        reasonNote: context.voidReason?.reasonNote ?? null,
      })),
    );
    const bookIds = [
      ...new Map(
        receipts
          .filter((receipt) => receiptTicketNosOf(receipt).length > 0)
          .map((receipt) => [String(receipt.bookId), receipt.bookId]),
      ).values(),
    ];
    const kept = await this.tickets.findMany(
      reader,
      {
        bookId: { $in: bookIds },
        status: { $ne: TICKET_STATUS.notPurchased },
        skippedUnpurchased: { $ne: true },
      },
      { select: "bookId", session: context.session },
    );
    const keptIds = new Set(kept.map((ticket) => String(ticket.bookId)));
    const emptied = bookIds.filter((id) => !keptIds.has(String(id)));
    if (emptied.length > 0) {
      await this.books.updateMany(
        reader,
        { _id: { $in: emptied } },
        { $set: { status: "revoked" } },
        { session: context.session },
      );
      const all = await this.tickets.findMany(
        reader,
        { bookId: { $in: emptied } },
        { select: "_id", session: context.session },
      );
      await this.tickets.softDeleteMany(
        reader,
        all.map((ticket) => ticket._id),
        { session: context.session },
      );
      await this.books.softDeleteMany(reader, emptied, {
        session: context.session,
      });
    }
    for (const bookId of bookIds.filter((id) => keptIds.has(String(id)))) {
      await this.reanchorBook(context, reader, bookId);
    }
  }

  /** 本上的進貨快照是作廢的這張單 → 改成剩下最早的那一批(沒有別批 = 不動)。 */
  private async reanchorBook(
    context: FormEffectContext,
    reader: OperatorContext,
    bookId: Types.ObjectId,
  ): Promise<void> {
    const book = await this.books.findOne(
      reader,
      { _id: bookId, purchaseSubmissionId: context.submissionId },
      { select: "_id", session: context.session },
    );
    if (book === null) {
      return;
    }
    const [next] = await this.receipts.findMany(
      reader,
      { bookId, submissionId: { $ne: context.submissionId } },
      {
        select: "submissionId rate amount receivedAt",
        sort: { receivedAt: 1 },
        session: context.session,
      },
    );
    const owner =
      next === undefined
        ? null
        : await this.submissions.findOne(
            reader,
            {
              _id: next.submissionId,
              status: { $in: [...PURCHASE_LIVE_STATUSES] },
            },
            { select: "values", session: context.session },
          );
    if (next === undefined || owner === null) {
      return;
    }
    const header = purchaseHeaderOf(owner.values);
    await this.books.updateMany(
      reader,
      { _id: bookId },
      {
        $set: {
          purchaseSubmissionId: next.submissionId,
          purchasedAt: header.purchaseDate,
          purchaseDealerId: toObjectId(header.dealerId),
          ...(next.rate === null ? {} : { rate: next.rate }),
          ...(next.amount === null ? {} : { cost: next.amount }),
        },
      },
      { session: context.session },
    );
  }

  /**
   * 側欄「進貨單」待點收:交易提交後讀這張單的任務,對現任與曾持有的審核者送 `badge:purchasing.purchase`
   * (送出派給 A、任務結束;改派由流程引擎送的 `badge:apply-center` 讓前端整份重抓)。盡力而為。
   */
  private publishBadgeAfterCommit(context: FormEffectContext): void {
    const { tenantId, submissionId } = context;
    if (tenantId === null) {
      return;
    }
    afterCommit(async () => {
      try {
        const tasks = await this.tasks.findMany(tenantId, { submissionId });
        const reviewers = new Set(
          tasks.flatMap((task) => [
            String(task.assigneeId),
            ...task.previousAssigneeIds.map(String),
          ]),
        );
        if (reviewers.size > 0) {
          await this.realtime.publishBadge(tenantId, PURCHASE_MODULE_KEY, [
            ...reviewers,
          ]);
        }
      } catch (error) {
        this.logger.warn(
          `進貨單 ${String(submissionId)} 的側欄計數信號沒有送出(盡力而為):${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
  }
}
