import { describe, expect, it } from "@jest/globals";

import {
  CHECKOUT_DENOMINATIONS,
  type CheckoutDraft,
  checkoutAdvancesCashOf,
  checkoutDeclaredProblemsOf,
  checkoutDeclaredTotalsOf,
  checkoutHandoverProblemOf,
  countStoreRedemptionPostCloseOf,
  countedTotalOf,
  expectedCashTotalOf,
  isDiffReasonRequired,
  parseCheckoutDeclared,
  parseCheckoutDraft,
  redemptionTotalProblemOf,
  registeredRedemptionsOf,
  requiresRedemptionTotal,
  serializeCheckoutDraft,
  unregisteredRedemptionsOf,
  withDeclaredCashItems,
} from "./checkout";

const stocktakeDraft = {
  version: 1 as const,
  orgId: "org-1",
  scopeCashPointId: "cp-1",
  startedAt: "2026-10-16T13:40:00.000Z",
  lines: [],
  unopened: [],
  lostReview: [],
};

const draft: CheckoutDraft = {
  version: 1,
  type: "shift",
  orgId: "org-1",
  shiftId: "shift-1",
  cashPointId: "cp-1",
  stocktake: { mode: "new", draft: stocktakeDraft },
  denominations: [
    { value: 1000, count: 8 },
    { value: 500, count: 3 },
    { value: 100, count: 18 },
    { value: 50, count: 6 },
    { value: 10, count: 37 },
    { value: 5, count: 12 },
    { value: 1, count: 20 },
  ],
  diffReasonKey: "wrong-change",
  diffReasonNote: null,
  leftForNext: 3000,
  successorId: "user-2",
};

describe("結帳內容(規格 6.9)", () => {
  it("序列化後讀得回來;三種盤點方式都收", () => {
    expect(parseCheckoutDraft(serializeCheckoutDraft(draft))).toEqual({
      ok: true,
      draft,
    });
    const reuse: CheckoutDraft = {
      ...draft,
      stocktake: { mode: "reuse", submissionId: "sub-1" },
    };
    expect(parseCheckoutDraft(serializeCheckoutDraft(reuse))).toEqual({
      ok: true,
      draft: reuse,
    });
    const skip: CheckoutDraft = {
      ...draft,
      stocktake: { mode: "skip", reasonKey: "short-staffed", reasonNote: null },
    };
    expect(parseCheckoutDraft(serializeCheckoutDraft(skip))).toEqual({
      ok: true,
      draft: skip,
    });
  });

  it("形狀不對 → 讀不懂(不是 JSON、沒有班、面額不是整數、跳過沒有原因、盤點方式不認得)", () => {
    expect(parseCheckoutDraft("{")).toEqual({ ok: false, problem: "not_json" });
    expect(parseCheckoutDraft({ ...draft, shiftId: "" })).toMatchObject({
      ok: false,
      problem: "header",
    });
    expect(
      parseCheckoutDraft({
        ...draft,
        denominations: [{ value: 1000, count: 1.5 }],
      }),
    ).toMatchObject({ ok: false, problem: "denominations" });
    expect(
      parseCheckoutDraft({
        ...draft,
        stocktake: { mode: "skip", reasonKey: "" },
      }),
    ).toMatchObject({ ok: false, problem: "stocktake" });
    expect(
      parseCheckoutDraft({ ...draft, stocktake: { mode: "later" } }),
    ).toMatchObject({ ok: false, problem: "stocktake" });
  });

  it("實點 = 各面額 × 張數的合計;面額表七種", () => {
    expect(CHECKOUT_DENOMINATIONS).toEqual([1000, 500, 100, 50, 10, 5, 1]);
    expect(countedTotalOf(draft.denominations)).toBe(12_050);
    expect(countedTotalOf([])).toBe(0);
  });

  it("應有 = 各項金額加總(每項已帶正負號)", () => {
    expect(
      expectedCashTotalOf([
        { kind: "opening", amount: 3000 },
        { kind: "sales", amount: 14_550 },
        { kind: "redemptions", amount: -1200 },
        { kind: "deposits", amount: -4000 },
      ]),
    ).toBe(12_350);
  });

  it("差額不為 0 時原因必填", () => {
    expect(isDiffReasonRequired(0)).toBe(false);
    expect(isDiffReasonRequired(-300)).toBe(true);
    expect(isDiffReasonRequired(50)).toBe(true);
  });

  it("交接(規格 6.9):留給下一班 > 0 要接班人;沒有接班人必須是 0;金額要是非負整數;不超過實點", () => {
    expect(
      checkoutHandoverProblemOf({
        leftForNext: 3000,
        successorId: "user-2",
        counted: 2999,
      }),
    ).toBe("exceeds_counted");
    expect(
      checkoutHandoverProblemOf({
        leftForNext: 3000,
        successorId: "user-2",
        counted: 3000,
      }),
    ).toBeNull();
    expect(
      checkoutHandoverProblemOf({ leftForNext: 3000, successorId: "user-2" }),
    ).toBeNull();
    expect(
      checkoutHandoverProblemOf({ leftForNext: 0, successorId: null }),
    ).toBeNull();
    expect(
      checkoutHandoverProblemOf({ leftForNext: 3000, successorId: null }),
    ).toBe("must_be_zero");
    expect(
      checkoutHandoverProblemOf({ leftForNext: -1, successorId: "user-2" }),
    ).toBe("invalid_amount");
    expect(
      checkoutHandoverProblemOf({ leftForNext: 10.5, successorId: "user-2" }),
    ).toBe("invalid_amount");
  });
});

/** 已登記 1,200 時的兌獎合計檢查。 */
const totalProblemOf = (requiresTotal: boolean, total: number | null) =>
  redemptionTotalProblemOf({ requiresTotal, total, registered: 1200 });

describe("張數店的兌獎合計(客戶回饋 2026-12、M-1)", () => {
  const items = [
    { kind: "opening" as const, amount: 3000 },
    { kind: "sales" as const, amount: 14_550 },
    { kind: "redemptions" as const, amount: -1200 },
    { kind: "deposits" as const, amount: -4000 },
  ];

  it("張數店與轉換中要填;編號店不用", () => {
    expect(requiresRedemptionTotal("count")).toBe(true);
    expect(requiresRedemptionTotal("converting")).toBe(true);
    expect(requiresRedemptionTotal("numbered")).toBe(false);
  });

  it("檢查:必填、不能小於已登記;編號店不能填", () => {
    expect(totalProblemOf(true, null)).toBe("required");
    expect(totalProblemOf(true, 1.5)).toBe("required");
    expect(totalProblemOf(true, 1199)).toBe("below_registered");
    expect(totalProblemOf(true, 1200)).toBeNull();
    expect(totalProblemOf(true, 12_000)).toBeNull();
    expect(totalProblemOf(false, null)).toBeNull();
    expect(totalProblemOf(false, 12_000)).toBe("not_allowed");
  });

  it("CS-30a:已登記 1,200、合計 12,000 → 兌獎後面加一列未逐張登記 −10,800;應有的兌獎合計 = −12,000", () => {
    expect(registeredRedemptionsOf(items)).toBe(1200);
    const declared = withDeclaredCashItems(items, { redemptionTotal: 12_000 });
    expect(declared.map((item) => [item.kind, item.amount])).toEqual([
      ["opening", 3000],
      ["sales", 14_550],
      ["redemptions", -1200],
      ["unregistered_redemptions", -10_800],
      ["deposits", -4000],
    ]);
    expect(expectedCashTotalOf(declared)).toBe(3000 + 14_550 - 12_000 - 4000);
    // 編號店(沒有合計)原樣
    expect(withDeclaredCashItems(items, { redemptionTotal: null })).toEqual(
      items,
    );
  });

  it("驗算例(M-1):合計 12,000、交班時已登記 1,200;交班後撤銷 200 → 未逐張 11,000,不記事後更正;補登到 12,500 → 未逐張 0、事後更正 −500", () => {
    // 交班時
    expect(unregisteredRedemptionsOf(12_000, 1200)).toBe(10_800);
    expect(countStoreRedemptionPostCloseOf(12_000, 1200)).toBe(0);
    // 交班後撤銷一筆 200:目前歸在這班的已登記 1,000
    expect(unregisteredRedemptionsOf(12_000, 1000)).toBe(11_000);
    expect(countStoreRedemptionPostCloseOf(12_000, 1000)).toBe(0);
    // 已登記 + 未逐張 = 合計
    expect(1000 + unregisteredRedemptionsOf(12_000, 1000)).toBe(12_000);
    // 補登到 12,500:超過合計的 500 才是事後更正(抽屜多付出)
    expect(unregisteredRedemptionsOf(12_000, 12_500)).toBe(0);
    expect(countStoreRedemptionPostCloseOf(12_000, 12_500)).toBe(-500);
  });

  it("結帳內容:兌獎合計讀得回來;缺席 = 不帶;不是非負整數 → 讀不懂", () => {
    const withTotal: CheckoutDraft = { ...draft, redemptionTotal: 12_000 };
    expect(parseCheckoutDraft(serializeCheckoutDraft(withTotal))).toEqual({
      ok: true,
      draft: withTotal,
    });
    expect(parseCheckoutDraft(serializeCheckoutDraft(draft))).toEqual({
      ok: true,
      draft,
    });
    expect(
      parseCheckoutDraft(
        serializeCheckoutDraft({ ...draft, redemptionTotal: -1 }),
      ),
    ).toMatchObject({ ok: false, problem: "redemption_total" });
  });
});

describe("交班第 ③ 步申報:電腦型、運彩、客戶代墊款(客戶回饋 2026-12)", () => {
  const items = [
    { kind: "opening", amount: 3000 },
    { kind: "sales", amount: 14_550 },
    { kind: "redemptions", amount: -1200 },
    { kind: "deposits", amount: -4000 },
  ];
  const declared = {
    computerSales: 8000,
    computerRedemptions: 1500,
    giftTotal: 0,
    sportsBalance: 10_000,
    customerAdvances: [
      {
        accountId: "ca-1",
        direction: "advance" as const,
        amount: 3000,
        note: null,
      },
    ],
  };

  it("ST-18-2 驗算:應有 = 12,350 + (8,000 − 1,500) + 10,000 − 3,000 = 25,850;申報四項放最後", () => {
    const all = withDeclaredCashItems(items, { declared });
    expect(all.slice(-4).map((item) => [item.kind, item.amount])).toEqual([
      ["computer_lottery", 6500],
      ["gifts", 0],
      ["sports_lottery", 10_000],
      ["customer_advances", -3000],
    ]);
    expect(expectedCashTotalOf(all)).toBe(25_850);
    // 舊的結帳內容(沒有申報)原樣
    expect(withDeclaredCashItems(items, {})).toEqual(items);
  });

  it("這一班贈送總金額(2026-12-06;第 17 章 #16):滿 1,000 送 50 三位 = 150,應有扣掉;放在電腦型後面", () => {
    const all = withDeclaredCashItems(items, {
      declared: { ...declared, giftTotal: 150 },
    });
    expect(
      all
        .filter((item) => ["computer_lottery", "gifts"].includes(item.kind))
        .map((item) => [item.kind, item.amount]),
    ).toEqual([
      ["computer_lottery", 6500],
      ["gifts", -150],
    ]);
    expect(expectedCashTotalOf(all)).toBe(25_850 - 150);
    expect(
      checkoutDeclaredTotalsOf({ ...declared, giftTotal: 150 }),
    ).toMatchObject({
      giftTotal: 150,
    });
  });

  it("贈送格式(第 17 章 #17):負數、小數擋下;加欄位前的結帳內容沒有贈送 → 讀成 0", () => {
    expect(checkoutDeclaredProblemsOf({ ...declared, giftTotal: -10 })).toEqual(
      ["giftTotal"],
    );
    expect(checkoutDeclaredProblemsOf({ ...declared, giftTotal: 1.5 })).toEqual(
      ["giftTotal"],
    );
    const legacy: Record<string, unknown> = { ...declared };
    delete legacy.giftTotal;
    expect(parseCheckoutDeclared(legacy)).toEqual({
      ...declared,
      giftTotal: 0,
    });
    expect(
      parseCheckoutDeclared({ ...declared, giftTotal: "150" }),
    ).toBeUndefined();
  });

  it("代墊 −、應付客戶 +;運彩結餘可以負數", () => {
    expect(
      checkoutAdvancesCashOf([
        { direction: "advance", amount: 3000 },
        { direction: "payable", amount: 1200 },
      ]),
    ).toBe(-1800);
    expect(
      checkoutDeclaredProblemsOf({ ...declared, sportsBalance: -2500 }),
    ).toEqual([]);
  });

  it("檢查:電腦型不能負數;代墊款列要帳戶、金額 > 0", () => {
    expect(
      checkoutDeclaredProblemsOf({
        computerSales: -1,
        computerRedemptions: 0,
        giftTotal: 0,
        sportsBalance: 1.5,
        customerAdvances: [
          { accountId: "", direction: "payable", amount: 0, note: null },
        ],
      }),
    ).toEqual([
      "computerSales",
      "sportsBalance",
      "customerAdvances.0.accountId",
      "customerAdvances.0.amount",
    ]);
  });

  it("結帳內容:申報讀得回來;缺席 = 不帶;方向不對 → 讀不懂", () => {
    const withDeclared: CheckoutDraft = { ...draft, declared };
    const parsed = parseCheckoutDraft(serializeCheckoutDraft(withDeclared));
    expect(parsed).toEqual({ ok: true, draft: withDeclared });
    expect(parseCheckoutDraft(serializeCheckoutDraft(draft))).toEqual({
      ok: true,
      draft,
    });
    const broken = JSON.stringify({
      ...withDeclared,
      stocktake: { mode: "reuse", submissionId: "s-1" },
      declared: {
        ...declared,
        customerAdvances: [
          { accountId: "ca-1", direction: "collect", amount: 1 },
        ],
      },
    });
    expect(parseCheckoutDraft(broken)).toEqual({
      ok: false,
      problem: "declared",
    });
  });

  it("送出快照 / 營運報表的申報合計:代墊、應付客戶依方向分開加總", () => {
    expect(
      checkoutDeclaredTotalsOf({
        computerSales: 8000,
        computerRedemptions: 1500,
        giftTotal: 150,
        sportsBalance: -2000,
        customerAdvances: [
          { direction: "advance", amount: 3000 },
          { direction: "advance", amount: 200 },
          { direction: "payable", amount: 500 },
        ],
      }),
    ).toEqual({
      computerSales: 8000,
      computerRedemptions: 1500,
      giftTotal: 150,
      sportsBalance: -2000,
      advanceCount: 2,
      advanceAmount: 3200,
      payableCount: 1,
      payableAmount: 500,
    });
  });
});
