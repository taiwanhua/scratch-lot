import type { LotteryOperationsReportQuery } from "@repo/graphql";

type OperationsStore =
  LotteryOperationsReportQuery["lotteryOperationsReport"]["stores"][number];

const tally = (count: number, amount: number) => ({
  __typename: "LotteryOperationsTally" as const,
  count,
  amount,
});

/**
 * 營運報表一家店的客戶代墊款(空)與銀未兌區塊(客戶回饋 2026-12 B9):銀未兌登記 2 筆(給客戶 15,960)、
 * 已領獎 1 筆、期末未領獎 1 筆。`scale` 是那家店的比例(第二家店減半)。
 */
export const operationsCustomerBlocksOf = (
  scale: (value: number) => number,
): Pick<OperationsStore, "customerAdvances" | "unredeemedPrizes"> => ({
  customerAdvances: {
    __typename: "LotteryOperationsCustomerAdvances",
    types: [],
    customerOwes: 0,
    storeOwes: 0,
  },
  unredeemedPrizes: {
    __typename: "LotteryOperationsUnredeemedPrizes",
    registered: tally(2, scale(15_960)),
    reversed: tally(0, 0),
    claimed: tally(1, scale(7980)),
    unclaimedAtEnd: tally(1, scale(7980)),
  },
});
