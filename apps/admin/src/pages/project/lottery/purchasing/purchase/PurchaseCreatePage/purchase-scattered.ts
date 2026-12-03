import {
  PURCHASE_MODE,
  displayBookNo,
  formatTicketNo,
  scatteredTicketNosText,
} from "@repo/domain/project/lottery";

import type {
  AddBookResult,
  BookRow,
  PurchaseGame,
  ScannedBook,
} from "./purchase-form";

/**
 * 進貨單新增頁的零散進貨純函式(2026-12 客戶回饋 P8–P10;Figma PU-05-2):刷兩端成一段、
 * [只要這一張]、等另一端的列、區段文字、整本列 / 零散張數。
 */

/** 零散列的張號(等另一端 = 空)。 */
export const ticketNosOfRow = (book: ScannedBook): readonly string[] =>
  book.ticketNos ?? [];

/**
 * 零散進貨刷一端(2026-12-03 定案;Figma PU-05-2):
 *
 * - 同一本有整本列 → 重複
 * - 同一本有等另一端的列 → 這張是另一端:小的是起號(哪端先刷都可以),刷同一張 = 只要這一張;
 *   和同一本別段重疊 → 擋下
 * - 沒有等的列 → 新的一列「等另一端」(刷別本時前一列照樣等,不會變成單張);這張落在同一本別段裡 → 擋下
 */
export const addScatteredEnd = (
  books: readonly ScannedBook[],
  sameBook: readonly ScannedBook[],
  scan: {
    game: PurchaseGame;
    bookNo: string;
    ticketNo: number;
    rate: number;
    newRowId: () => string;
  },
): AddBookResult => {
  const bookNo = displayBookNo(scan.bookNo);
  if (sameBook.some((book) => book.mode !== PURCHASE_MODE.scattered)) {
    return { kind: "duplicate", bookNo };
  }
  const taken = new Set(sameBook.flatMap((book) => ticketNosOfRow(book)));
  const pending = sameBook.find((book) => book.pendingEnd !== undefined);
  if (pending === undefined) {
    if (taken.has(formatTicketNo(scan.ticketNo))) {
      return { kind: "overlap", bookNo };
    }
    return {
      kind: "waiting",
      bookNo,
      ticketNo: scan.ticketNo,
      books: [
        ...books,
        {
          rowId: scan.newRowId(),
          gameId: scan.game.id,
          bookNo: scan.bookNo,
          lastTicketNo: scan.ticketNo,
          rate: scan.rate,
          mode: PURCHASE_MODE.scattered,
          ticketNos: [],
          pendingEnd: scan.ticketNo,
        },
      ],
    };
  }
  const completed = completeSegment(pending, scan.ticketNo);
  if (ticketNosOfRow(completed).some((no) => taken.has(no))) {
    return { kind: "overlap", bookNo };
  }
  return {
    kind: "added",
    books: books.map((book) =>
      book.rowId === pending.rowId ? completed : book,
    ),
  };
};

/** 等另一端的列刷到另一端(或 [只要這一張] = 同一張):張號 = 兩端之間。 */
const completeSegment = (row: ScannedBook, otherEnd: number): ScannedBook => {
  const first = Math.min(row.pendingEnd ?? otherEnd, otherEnd);
  const last = Math.max(row.pendingEnd ?? otherEnd, otherEnd);
  return {
    ...row,
    pendingEnd: undefined,
    lastTicketNo: last,
    ticketNos: Array.from({ length: last - first + 1 }, (_, index) =>
      formatTicketNo(first + index),
    ),
  };
};

/** [只要這一張]:等另一端的列只進刷到的那一張。 */
export const keepSingleTicket = (
  books: readonly ScannedBook[],
  rowId: string,
): ScannedBook[] =>
  books.map((book) =>
    book.rowId === rowId && book.pendingEnd !== undefined
      ? completeSegment(book, book.pendingEnd)
      : book,
  );

/** 還在等另一端的列(有就不能存草稿 / 送出)。 */
export const waitingRowsOf = (books: readonly ScannedBook[]): ScannedBook[] =>
  books.filter((book) => book.pendingEnd !== undefined);

/** 零散列的張號區段文字(`#061–100`、單張 `#071`)。 */
export const segmentTextOf = (book: ScannedBook): string => {
  const nos = ticketNosOfRow(book);
  const first = nos.at(0);
  const last = nos.at(-1);
  return first === undefined || last === undefined
    ? ""
    : `#${scatteredTicketNosText(Number(first), Number(last)).replace("-", "–")}`;
};

/** 整本列(零散列不是一本)。 */
export const wholeRowsOf = <T extends ScannedBook>(rows: readonly T[]): T[] =>
  rows.filter((row) => row.mode !== PURCHASE_MODE.scattered);

/** 零散列的張數合計。 */
export const scatteredTicketsOf = (rows: readonly BookRow[]): number =>
  rows
    .filter((row) => row.mode === PURCHASE_MODE.scattered)
    .reduce((sum, row) => sum + row.tickets, 0);
