import type { LotteryPurchaseReceivingFieldsFragment } from "@repo/graphql";

/**
 * 進貨單檢視頁的點收區塊測試資料(Figma PU-06;零散列 PU-06-2)。從 `purchase-fixtures.ts` 分出來
 * (那邊再匯出,既有的引用不變)。
 */
export const receivingRow = (
  rowId: string,
  bookNo: string,
  lastTicketNo: number,
  bookPrice: number,
  received: boolean,
) => ({
  __typename: "LotteryPurchaseReceivingRow" as const,
  rowId,
  mode: "whole",
  bookNo,
  lastTicketNo,
  ticketNos: null,
  tickets: 100,
  bookPrice,
  rate: 92,
  amount: Math.round((bookPrice * 92) / 100),
  received,
  receivedAt: received ? "2026-10-13T01:40:00.000Z" : null,
  batchId: null,
});

/** Figma PU-06:5164 叫貨 5、已刷 4;5201 叫貨 1、已刷 1(審核中那一筆)。 */
export const purchaseReceiving = (
  submissionId = "doc-p33",
): LotteryPurchaseReceivingFieldsFragment => ({
  __typename: "LotteryPurchaseReceiving",
  submissionId,
  canReceive: true,
  receivedCount: 5,
  totalCount: 6,
  wholeReceivedCount: 5,
  wholeTotalCount: 6,
  scatteredReceivedTickets: 0,
  scatteredTotalTickets: 0,
  groups: [
    {
      __typename: "LotteryPurchaseReceivingGroup",
      gameId: "game-5164",
      gameCode: "5164",
      gameName: "發大財",
      unitPrice: 200,
      requestedBooks: 5,
      receivedBooks: 4,
      subtotal: 92_368,
      rows: [
        receivingRow("row-1", "0056527", 99, 20_000, true),
        receivingRow("row-2", "0056528", 99, 20_000, true),
        receivingRow("row-3", "0056529", 99, 20_000, true),
        receivingRow("row-4", "0056530", 101, 20_400, true),
        receivingRow("row-5", "0056531", 99, 20_000, false),
      ],
    },
    {
      __typename: "LotteryPurchaseReceivingGroup",
      gameId: "game-5201",
      gameCode: "5201",
      gameName: "金好運",
      unitPrice: 100,
      requestedBooks: 1,
      receivedBooks: 1,
      subtotal: 9200,
      rows: [receivingRow("row-6", "0001233", 99, 10_000, true)],
    },
  ],
  batches: [],
});

/**
 * 有零散列的點收區塊(Figma PU-06-2):5164 一本整本(已點收)+ 056700 的 #061–100 零散一段(40 張,未點收)。
 * 刷零散列頭尾兩張:先刷一端 → 等另一端,再刷另一端(帶 `pairCode`)→ 點收。
 */
export const scatteredPurchaseReceiving =
  (): LotteryPurchaseReceivingFieldsFragment => ({
    ...purchaseReceiving(),
    receivedCount: 1,
    totalCount: 2,
    wholeReceivedCount: 1,
    wholeTotalCount: 1,
    scatteredReceivedTickets: 0,
    scatteredTotalTickets: 40,
    groups: [
      {
        __typename: "LotteryPurchaseReceivingGroup",
        gameId: "game-5164",
        gameCode: "5164",
        gameName: "發大財",
        unitPrice: 200,
        requestedBooks: null,
        receivedBooks: 1,
        subtotal: 25_760,
        rows: [
          receivingRow("row-1", "0056527", 99, 20_000, true),
          {
            ...receivingRow("row-s", "0056700", 100, 8000, false),
            mode: "scattered",
            ticketNos: "061-100",
            tickets: 40,
          },
        ],
      },
    ],
  });
