import { PURCHASE_MODE } from "@repo/domain/project/lottery";

/** 這次點收的列裡,整本幾本、零散幾段(列沒在清單上的照整本算)。 */
export const receiveAmountOf = (
  rowIds: Iterable<string>,
  rows: readonly { rowId: string; mode: string }[],
): { books: number; segments: number } => {
  const scattered = new Set(
    rows
      .filter((row) => row.mode === PURCHASE_MODE.scattered)
      .map((row) => row.rowId),
  );
  let segments = 0;
  let books = 0;
  for (const rowId of rowIds) {
    if (scattered.has(rowId)) {
      segments += 1;
    } else {
      books += 1;
    }
  }
  return { books, segments };
};

/**
 * 數量文字的 key 與參數(2026-12 客戶回饋批次 6):只有整本 → null(呼叫端照舊「N 本」);
 * 有零散段 →「N 本 + M 段」,只有零散段 →「M 段」。
 */
export const receiveAmountTextOf = (amount: {
  books: number;
  segments: number;
}):
  | { key: "amountBooksAndSegments"; books: number; segments: number }
  | { key: "amountSegments"; segments: number }
  | null => {
  if (amount.segments === 0) {
    return null;
  }
  return amount.books === 0
    ? { key: "amountSegments", segments: amount.segments }
    : {
        key: "amountBooksAndSegments",
        books: amount.books,
        segments: amount.segments,
      };
};
