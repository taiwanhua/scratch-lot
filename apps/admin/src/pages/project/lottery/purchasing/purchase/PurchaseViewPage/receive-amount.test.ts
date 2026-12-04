import { describe, expect, it } from "@jest/globals";

import { receiveAmountOf, receiveAmountTextOf } from "./receive-amount";

const rows = [
  { rowId: "w1", mode: "whole" },
  { rowId: "w2", mode: "whole" },
  { rowId: "s1", mode: "scattered" },
  { rowId: "s2", mode: "scattered" },
];

/** [完成這次點收] 的數量(2026-12 客戶回饋批次 6):只有整本照舊「N 本」,有零散段「N 本 + M 段」。 */
describe("receiveAmountTextOf", () => {
  it("只有整本 → null(照舊「N 本」)", () => {
    expect(receiveAmountTextOf(receiveAmountOf(["w1", "w2"], rows))).toBeNull();
  });

  it("整本 + 零散段 →「N 本 + M 段」;只有零散段 →「M 段」", () => {
    expect(
      receiveAmountTextOf(receiveAmountOf(["w1", "s1", "s2"], rows)),
    ).toEqual({ key: "amountBooksAndSegments", books: 1, segments: 2 });
    expect(receiveAmountTextOf(receiveAmountOf(["s2"], rows))).toEqual({
      key: "amountSegments",
      segments: 1,
    });
  });
});
