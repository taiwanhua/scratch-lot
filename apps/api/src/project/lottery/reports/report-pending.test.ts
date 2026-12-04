import { describe, expect, it } from "@jest/globals";
import { Types } from "mongoose";

import { TICKET_EVENT_TYPE, TICKET_STATUS } from "@repo/domain/project/lottery";

import type { OperatorContext } from "../../../database/operator-context";
import type {
  LotteryBooksRepository,
  LotteryTicketEventsRepository,
} from "../../database/lottery-inventory/lottery-inventory.repository";
import { loadBookPendings } from "./report-pending";

const at = (day: number) => new Date(Date.UTC(2026, 11, day));
const reader = {} as OperatorContext;

/**
 * 報表的待標註(2026-12 客戶回饋批次 6):零散本迄號超過標準張數時也扣未進貨,和 domain 的
 * `pendingSkipCountOf`(迄號 − 標準張數 − 已標跳號 − 未進貨)同一個公式;那一刻的未進貨照事件往回推。
 */
describe("loadBookPendings:零散本", () => {
  it("迄號 101、標準 100:12/1 進 #001–060(未進貨 41)→ 待標註 0;12/5 點收 #061–101 後 → 待標註 1", async () => {
    const bookId = new Types.ObjectId();
    const filters: unknown[] = [];
    const books = {
      findMany: () =>
        Promise.resolve([
          {
            _id: bookId,
            lastTicketNo: "101",
            standardTickets: 100,
            skippedTicketNos: [],
            status: "normal",
            ticketCounts: { notPurchased: 0, stock: 101 },
          },
        ]),
    } as unknown as LotteryBooksRepository;
    // 第二批點收:41 張 未進貨 → 未售(進貨事件)
    const events = {
      findMany: (_reader: unknown, filter: unknown) => {
        filters.push(filter);
        return Promise.resolve(
          Array.from({ length: 41 }, () => ({
            bookId,
            type: TICKET_EVENT_TYPE.purchase,
            at: at(5),
            from: { status: TICKET_STATUS.notPurchased },
            to: { status: TICKET_STATUS.unsold },
          })),
        );
      },
      aggregate: () => Promise.resolve([]),
    } as unknown as LotteryTicketEventsRepository;

    const pendings = await loadBookPendings(reader, { books, events }, [
      bookId,
    ]);

    // 12/3:還有 41 張未進貨 → 101 − 100 − 0 − 41 < 0 → 0(以前沒扣未進貨,會算成 1)
    expect(pendings.pendingAt(bookId, at(3))).toBe(0);
    // 60 張的一組(第一批)不會被當成整本扣待標註,待查的一組也不扣
    expect(pendings.adjustmentOf(bookId, at(3), 60)).toBe(0);
    expect(pendings.remainderAdjustmentOf(bookId, at(3), 60)).toBe(0);
    // 12/6:全部進了 → 和一般迄號 101 的本一樣待標註 1
    expect(pendings.pendingAt(bookId, at(6))).toBe(1);
    // 「改成跳號」不讀(迄號與跳號同時 + N,用現在的值算剛好抵掉)
    expect(JSON.stringify(filters)).toContain(
      JSON.stringify({ $ne: TICKET_EVENT_TYPE.notPurchasedSkip }),
    );
  });
});
