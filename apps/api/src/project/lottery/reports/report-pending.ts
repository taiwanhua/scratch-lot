import type { Types } from "mongoose";

import { TICKET_EVENT_TYPE, TICKET_STATUS } from "@repo/domain/project/lottery";

import type { OperatorContext } from "../../../database/operator-context";
import type {
  LotteryBooksRepository,
  LotteryTicketEventsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";

/** 一本的待標註與作廢資訊(報表用)。 */
interface BookMeta {
  /** 迄號 − 標準張數(> 0 才可能有待標註)。 */
  surplus: number;
  standard: number;
  /** 現在已標的跳號數。 */
  skippedNow: number;
  /** 跳號 +1 / 取消跳號 −1 的時間(只讀可能有待標註的本)。 */
  skipChanges: { at: Date; delta: number }[];
  /** 現在的未進貨張數(零散本)。 */
  notPurchasedNow: number;
  /**
   * 未進貨張數的變化:離開未進貨(零散點收)−1、回到未進貨(作廢)+1(只讀可能有待標註的本)。
   * 「改成跳號」(M-4)不算:迄號與跳號同時 + N、未進貨淨數不變,用現在的迄號與跳號算剛好抵掉
   */
  notPurchasedChanges: { at: Date; delta: number }[];
  /** 進貨作廢 / 期初建檔作廢的時間(已撤銷的本;沒作廢 = null)。 */
  voidedAt: Date | null;
}

/**
 * 報表的「待標註跳號」與「已撤銷的本」(使用者 10/27 定案甲):**待標註的跳號(拆本前還沒標的)實體不存在,
 * 不算庫存張數與成本**;作廢的本從作廢那一刻起不算期末庫存。
 *
 * - 某一刻的待標註張數 = 迄號 − 標準張數 − 那一刻已標的跳號(= 現在已標的 − 那一刻之後的跳號淨數)
 *   − 那一刻的未進貨張數(零散本;= 現在的 − 那一刻之後的未進貨淨數;和 domain `pendingSkipCountOf` 同一個公式)
 * - 整本一起動的一組張(進貨、進貨作廢、期初建檔與作廢、整本調貨、未拆的本盤點不在 / 確認遺失 / 尋回):張數 = 標準張數 + 待標註
 *   時扣掉待標註那幾張(成本扣同樣張數 × 這組的平均單張成本)。未拆的本只能整本調貨,其他動作也是整本
 */
export class BookPendings {
  constructor(private readonly meta: ReadonlyMap<string, BookMeta>) {}

  /** 這本在 `at` 那一刻的待標註張數。 */
  pendingAt(bookId: Types.ObjectId | string, at: Date): number {
    const meta = this.meta.get(String(bookId));
    if (meta === undefined || meta.surplus <= 0) {
      return 0;
    }
    const after = (changes: readonly { at: Date; delta: number }[]) =>
      changes
        .filter((change) => change.at >= at)
        .reduce((sum, change) => sum + change.delta, 0);
    const skipped = meta.skippedNow - after(meta.skipChanges);
    const notPurchased = meta.notPurchasedNow - after(meta.notPurchasedChanges);
    return Math.max(0, meta.surplus - skipped - notPurchased);
  }

  /**
   * 一組同一本的張要扣掉的待標註張數:那一刻還有待標註、而且這組是整本(張數 = 標準張數 + 待標註)→ 待標註張數;
   * 其他 → 0。
   */
  adjustmentOf(
    bookId: Types.ObjectId | string,
    at: Date,
    groupSize: number,
  ): number {
    const meta = this.meta.get(String(bookId));
    const pending = this.pendingAt(bookId, at);
    return meta !== undefined &&
      pending > 0 &&
      groupSize === meta.standard + pending
      ? pending
      : 0;
  }

  /**
   * 還待查的那一組要扣的待標註張數:還有待標註就扣(不超過這組;使用者 10/27 定案 M1)。整本待查後只處理一部分
   * (確認遺失、尋回幾張)時,還沒標的跳號沒有實體、不會被逐張處理,算在還待查的那一組。
   */
  remainderAdjustmentOf(
    bookId: Types.ObjectId | string,
    at: Date,
    groupSize: number,
  ): number {
    return Math.min(groupSize, this.pendingAt(bookId, at));
  }

  /** 這本在 `at` 之前已作廢(作廢那一刻起不算庫存)。 */
  revokedBefore(bookId: Types.ObjectId | string, at: Date): boolean {
    const voidedAt = this.meta.get(String(bookId))?.voidedAt ?? null;
    return voidedAt !== null && voidedAt < at;
  }
}

/** 一筆跳號 / 未進貨進出的事件記到這本的變化。 */
function recordChange(
  entry: BookMeta,
  event: {
    type: string;
    at: Date;
    from: { status: string } | null;
    to: { status: string };
  },
): void {
  if (
    event.type === TICKET_EVENT_TYPE.skip ||
    event.type === TICKET_EVENT_TYPE.unskip
  ) {
    entry.skipChanges.push({
      at: event.at,
      delta: event.type === TICKET_EVENT_TYPE.skip ? 1 : -1,
    });
    return;
  }
  const left = event.from?.status === TICKET_STATUS.notPurchased ? -1 : 0;
  const entered = event.to.status === TICKET_STATUS.notPurchased ? 1 : 0;
  entry.notPurchasedChanges.push({ at: event.at, delta: left + entered });
}

const numberOf = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** 讀這些本的待標註與作廢資訊(一次查本、一次查跳號事件、一次查作廢時間;不逐本查)。 */
export async function loadBookPendings(
  reader: OperatorContext,
  repositories: {
    books: LotteryBooksRepository;
    events: LotteryTicketEventsRepository;
  },
  bookIds: readonly Types.ObjectId[],
): Promise<BookPendings> {
  const unique = [...new Map(bookIds.map((id) => [String(id), id])).values()];
  if (unique.length === 0) {
    return new BookPendings(new Map());
  }
  const rows = await repositories.books.findMany(
    reader,
    { _id: { $in: unique } },
    // 期初建檔作廢的本軟刪除了(釋出本號),舊期間的報表仍要它的待標註與作廢時間
    {
      select:
        "lastTicketNo standardTickets skippedTicketNos status ticketCounts",
      includeDeleted: true,
    },
  );
  const meta = new Map<string, BookMeta>();
  for (const row of rows) {
    const standard = numberOf(row.standardTickets);
    meta.set(String(row._id), {
      surplus:
        standard > 0 ? Math.max(0, numberOf(row.lastTicketNo) - standard) : 0,
      standard,
      skippedNow: (row.skippedTicketNos as string[] | undefined)?.length ?? 0,
      skipChanges: [],
      notPurchasedNow: numberOf(
        (row.ticketCounts as { notPurchased?: number } | undefined)
          ?.notPurchased,
      ),
      notPurchasedChanges: [],
      voidedAt: null,
    });
  }
  const withSurplus = rows
    .filter((row) => (meta.get(String(row._id))?.surplus ?? 0) > 0)
    .map((row) => row._id);
  const revoked = rows
    .filter((row) => row.status === "revoked")
    .map((row) => row._id);
  const [skips, voids] = await Promise.all([
    withSurplus.length === 0
      ? Promise.resolve([])
      : repositories.events.findMany(
          reader,
          {
            bookId: { $in: withSurplus },
            $or: [
              {
                type: {
                  $in: [TICKET_EVENT_TYPE.skip, TICKET_EVENT_TYPE.unskip],
                },
              },
              {
                type: { $ne: TICKET_EVENT_TYPE.notPurchasedSkip },
                $or: [
                  { "from.status": TICKET_STATUS.notPurchased },
                  { "to.status": TICKET_STATUS.notPurchased },
                ],
              },
            ],
          },
          { select: "bookId type at from to" },
        ),
    revoked.length === 0
      ? Promise.resolve([])
      : (repositories.events.aggregate(reader, [
          {
            $match: {
              bookId: { $in: revoked },
              type: {
                $in: [
                  TICKET_EVENT_TYPE.purchaseVoid,
                  TICKET_EVENT_TYPE.openingVoid,
                ],
              },
            },
          },
          { $group: { _id: "$bookId", at: { $min: "$at" } } },
        ]) as Promise<{ _id: Types.ObjectId; at: Date }[]>),
  ]);
  for (const event of skips) {
    const entry = meta.get(String(event.bookId));
    if (entry !== undefined) {
      recordChange(entry, event);
    }
  }
  for (const row of voids) {
    const entry = meta.get(String(row._id));
    if (entry !== undefined) {
      entry.voidedAt = row.at;
    }
  }
  return new BookPendings(meta);
}
