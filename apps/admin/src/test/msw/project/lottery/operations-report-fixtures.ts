import type { LotteryOperationsReportQuery } from "@repo/graphql";

type OperationsStore =
  LotteryOperationsReportQuery["lotteryOperationsReport"]["stores"][number];

/** 營運報表示範數字的組件(`reports-handlers.ts` 的 `operationsStore` 用;mock 模式與測試同一份)。 */

export const movement = (
  type: string,
  count: number,
  drawer: number,
  vault: number,
) => ({
  __typename: "LotteryOperationsCashMovement" as const,
  type,
  count,
  drawer,
  vault,
});

export const outstandingItem = (
  kind: string,
  count: number,
  amount: number,
  serialNos: string[],
) => ({
  __typename: "LotteryOperationsOutstandingItem" as const,
  kind,
  count,
  amount,
  serialNos,
});

/**
 * 區塊 4 的示範數字:期初加減各列 = 期末(核對 0)。`n` 依第幾家店縮小、`cost` 沒有成本權限時是 null。
 */
export const inventoryOf = (
  n: (value: number) => number,
  cost: (value: number) => number | null,
): OperationsStore["inventory"] => {
  const tickets = {
    opening: n(1200),
    purchase: n(500),
    transferIn: n(100),
    transferOut: n(100),
    sales: n(211),
    scrap: 2,
    newInvestigating: 3,
    investigateRecovered: 1,
  };
  const costs = {
    opening: n(220_800),
    purchase: n(92_000),
    transferIn: n(18_400),
    transferOut: n(18_400),
    sales: n(38_824),
    scrap: 368,
    newInvestigating: 552,
    investigateRecovered: 184,
  };
  const ending = (values: typeof tickets) =>
    values.opening +
    values.purchase +
    values.transferIn -
    values.transferOut -
    values.sales -
    values.scrap -
    values.newInvestigating +
    values.investigateRecovered;
  const money = (value: number) => (cost(1) === null ? null : value);
  return {
    __typename: "LotteryOperationsInventory",
    openingTickets: tickets.opening,
    openingCost: money(costs.opening),
    openingEntryBooks: 0,
    openingEntryVoidBooks: 0,
    openingEntryFixTickets: 0,
    openingEntryTickets: 0,
    openingEntryCost: money(0),
    purchaseBooks: 5,
    purchaseVoidBooks: 0,
    purchaseTickets: tickets.purchase,
    purchaseCost: money(costs.purchase),
    transferInTickets: tickets.transferIn,
    transferInAmount: money(costs.transferIn),
    transferOutTickets: tickets.transferOut,
    transferOutCost: money(costs.transferOut),
    transferOutAmount: money(n(19_000)),
    transferGain: money(n(19_000) - costs.transferOut),
    salesTickets: tickets.sales,
    salesCost: money(costs.sales),
    wholesaleTickets: 0,
    wholesaleCost: money(0),
    scrapTickets: tickets.scrap,
    scrapCost: money(costs.scrap),
    scrapUndoTickets: 0,
    scrapUndoCost: money(0),
    matchCostAdjustCost: money(0),
    newInvestigatingTickets: tickets.newInvestigating,
    newInvestigatingCost: money(costs.newInvestigating),
    investigateRecoveredTickets: tickets.investigateRecovered,
    investigateRecoveredCost: money(costs.investigateRecovered),
    lostRecoveredTickets: 0,
    lostRecoveredCost: money(0),
    pendingAdjustTickets: 0,
    pendingAdjustCost: money(0),
    endingTickets: ending(tickets),
    endingCost: money(ending(costs)),
    checkTickets: 0,
    checkCost: money(0),
    inTransitTickets: n(100),
    inTransitAmount: money(n(19_000)),
    investigatingTickets: 3,
    investigatingCost: money(552),
    investigatingBooks: 2,
    investigatingBookIds: ["book-1", "book-2"],
    investigatingUnmatchedTickets: 0,
    lostTickets: 0,
    lostCost: money(0),
    skippedTickets: 1,
  };
};

const wholesaleDocuments = (
  count: number,
  books: number,
  tickets: number,
  amount: number,
  serialNos: string[],
) => ({
  __typename: "LotteryOperationsWholesaleDocuments" as const,
  count,
  books,
  tickets,
  amount,
  serialNos,
});

/**
 * 2b 批售的示範數字(專案規格 21.9 驗算 #8 的數字):第一家店批售一張(2 本、37,200 / 原成本 36,400),
 * 另一張收了 20,000 還沒出貨、一張審核中;其他店沒有批售。`withCost` false = 沒有成本權限(原成本 null)。
 */
export const wholesaleOf = (
  index: number,
  withCost: boolean,
): OperationsStore["wholesale"] => {
  const cost = (value: number) => (withCost ? value : null);
  if (index !== 0) {
    return {
      __typename: "LotteryOperationsWholesale",
      customers: [],
      documents: [],
      receivedUnshipped: wholesaleDocuments(0, 0, 0, 0, []),
      pendingAtEnd: wholesaleDocuments(0, 0, 0, 0, []),
    };
  }
  return {
    __typename: "LotteryOperationsWholesale",
    customers: [
      {
        __typename: "LotteryOperationsWholesaleCustomer",
        customerId: "customer-1",
        customerName: "好運彩券行",
        documents: 1,
        books: 2,
        tickets: 200,
        amount: 37_200,
        cost: cost(36_400),
      },
    ],
    documents: [
      {
        __typename: "LotteryOperationsWholesaleDocument",
        submissionId: "wholesale-1",
        serialNo: "W-0001",
        voided: false,
        at: "2026-10-16T02:45:00.000Z",
        customerId: "customer-1",
        customerName: "好運彩券行",
        books: 2,
        tickets: 200,
        amount: 37_200,
        cost: cost(36_400),
        paymentMode: "collect_first",
        receivedAtEnd: 37_200,
        toReceiveAtEnd: 0,
      },
    ],
    receivedUnshipped: wholesaleDocuments(1, 0, 0, 20_000, ["W-0002"]),
    pendingAtEnd: wholesaleDocuments(1, 1, 100, 18_600, ["W-0003"]),
  };
};

/** 交班申報區塊(X7):第一家店 1 張有申報(電腦型銷售 8,000、贈送 200、代墊 1 筆 3,000),其他店沒有。 */
export const shiftDeclaredOf = (index: number) => ({
  __typename: "LotteryOperationsShiftDeclared" as const,
  checkoutCount: index === 0 ? 1 : 0,
  computerSales: index === 0 ? 8000 : 0,
  computerRedemptions: 0,
  giftTotal: index === 0 ? 200 : 0,
  sportsBalance: 0,
  advanceCount: index === 0 ? 1 : 0,
  advanceAmount: index === 0 ? 3000 : 0,
  payableCount: 0,
  payableAmount: 0,
});
