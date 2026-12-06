import { describe, expect, it } from "@jest/globals";

import { PURCHASE_MODE } from "@repo/domain/project/lottery";

import {
  type AddBookResult,
  type PurchaseGame,
  type ScannedBook,
  addScannedBook,
  groupBooks,
  purchaseValuesOf,
  requisitionProgressOf,
} from "./purchase-form";
import {
  keepSingleTicket,
  scatteredTicketsOf,
  segmentTextOf,
  waitingRowsOf,
  wholeRowsOf,
} from "./purchase-scattered";

const HOT: PurchaseGame = {
  __typename: "LotteryPurchaseGame",
  id: "g-5164",
  gameCode: "5164",
  name: "發大財",
  unitPrice: 200,
  ticketsPerBook: 100,
  bookPrice: 20_000,
  defaultRate: 92,
};
const GAMES = [HOT];
const SCATTERED = PURCHASE_MODE.scattered;

let sequence = 0;
const nextId = () => {
  sequence += 1;
  return `row-${String(sequence)}`;
};

const scan = (
  books: readonly ScannedBook[],
  ticketNo: string,
  bookNo = "056527",
): AddBookResult =>
  addScannedBook(
    books,
    `5164-1-${bookNo}-${ticketNo}-0-6`,
    GAMES,
    null,
    nextId,
    undefined,
    SCATTERED,
  );

const booksOf = (result: AddBookResult): ScannedBook[] => {
  if (result.kind !== "added" && result.kind !== "waiting") {
    throw new Error(result.kind);
  }
  return result.books;
};

const HEADER = {
  branchId: "org-a",
  requisitionNo: null,
  dealerId: "d1",
  selfPurchase: true,
  trusteeId: null,
  purchaseDate: "2026-12-03T16:00:00.000Z",
  paymentSource: "bank" as const,
  accountId: "acc-1",
  note: "",
};

describe("零散進貨刷兩端(2026-12 客戶回饋 P8–P10;PU-05-2)", () => {
  it("刷一端 → 一列等另一端;刷另一端(先刷大的也可以)→ 張號 = 兩端之間", () => {
    const first = scan([], "100");
    expect(first).toMatchObject({
      kind: "waiting",
      bookNo: "056527",
      ticketNo: 100,
    });
    const waiting = booksOf(first);
    expect(waitingRowsOf(waiting)).toHaveLength(1);
    const books = booksOf(scan(waiting, "061"));
    expect(waitingRowsOf(books)).toHaveLength(0);
    expect(books[0]).toMatchObject({
      mode: SCATTERED,
      lastTicketNo: 100,
    });
    const [row] = books;
    expect(row.ticketNos).toHaveLength(40);
    expect(segmentTextOf(row)).toBe("#061–100");
  });

  it("[只要這一張]:等另一端的列只進刷到的那一張;刷別本時前一列照樣等", () => {
    const one = booksOf(scan([], "071"));
    const two = booksOf(scan(one, "010", "056528"));
    expect(waitingRowsOf(two)).toHaveLength(2);
    const [firstRow] = two;
    const kept = keepSingleTicket(two, firstRow.rowId);
    expect(kept[0]).toMatchObject({ ticketNos: ["071"], lastTicketNo: 71 });
    expect(segmentTextOf(kept[0])).toBe("#071");
    expect(waitingRowsOf(kept)).toHaveLength(1);
  });

  it("同一本的另一段重疊 → 擋下;同一本已有整本列 → 重複", () => {
    const books = booksOf(scan(booksOf(scan([], "010")), "020"));
    expect(scan(books, "015")).toEqual({ kind: "overlap", bookNo: "056527" });
    const nextSegment = booksOf(scan(books, "030"));
    expect(scan(nextSegment, "005")).toEqual({
      kind: "overlap",
      bookNo: "056527",
    });
    const whole = booksOf(
      addScannedBook([], "5164-1-056600-100-0-6", GAMES, null, nextId),
    );
    expect(scan(whole, "001", "056600")).toEqual({
      kind: "duplicate",
      bookNo: "056600",
    });
  });

  it("分組:零散列張數 = 段的張數、金額 = 面額 × 張數;叫貨進度與整本數只算整本列;存值不帶等另一端的列", () => {
    const segment = booksOf(scan(booksOf(scan([], "061")), "100"));
    const withWhole = booksOf(
      addScannedBook(segment, "5164-1-056600-100-0-6", GAMES, null, nextId),
    );
    const pending = booksOf(scan(withWhole, "050", "056700"));
    const groups = groupBooks(pending, GAMES, new Map([["g-5164", 3]]));
    const { rows } = groups[0];
    expect(rows[0]).toMatchObject({
      tickets: 40,
      bookPrice: 8000,
      amount: 7360,
    });
    expect(wholeRowsOf(rows)).toHaveLength(1);
    expect(scatteredTicketsOf(rows)).toBe(40);
    expect(requisitionProgressOf(groups)).toMatchObject({ scanned: 1 });
    const values = purchaseValuesOf(HEADER, groups, []);
    expect(values.lines).toEqual([
      expect.objectContaining({
        mode: SCATTERED,
        book_no: "0056527",
        last_ticket_no: 100,
        ticket_nos: "061-100",
        tickets: 40,
        book_price: 8000,
      }),
      expect.objectContaining({ mode: "whole", ticket_nos: null }),
    ]);
  });
});
