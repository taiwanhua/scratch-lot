import { useQueryClient } from "@tanstack/react-query";

import {
  useLotteryBankAccountQuery,
  useLotteryBankAccountsQuery,
  useLotteryBankTransactionsQuery,
  useLotteryCustomerAdvanceAccountQuery,
  useLotteryCustomerAdvanceAccountsQuery,
  useLotteryCustomerAdvanceTransactionsQuery,
  useLotteryOutstandingSettlementsQuery,
  useLotteryUnredeemedPrizeQuery,
  useLotteryUnredeemedPrizesQuery,
} from "@repo/graphql";

/** 帳戶 / 交易寫入後重抓:帳戶列表、帳戶詳情、交易清單、待結清款項、客戶代墊款、銀未兌(只取 query 名那一段 key)。 */
export const useInvalidateAccounts = () => {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      useLotteryBankAccountsQuery.getKey({ input: {} }),
      useLotteryBankAccountQuery.getKey({ id: "" }),
      useLotteryBankTransactionsQuery.getKey({ input: { accountId: "" } }),
      useLotteryOutstandingSettlementsQuery.getKey(),
      useLotteryCustomerAdvanceAccountsQuery.getKey({ input: {} }),
      useLotteryCustomerAdvanceAccountQuery.getKey({ id: "" }),
      useLotteryCustomerAdvanceTransactionsQuery.getKey({
        input: { accountId: "" },
      }),
      useLotteryUnredeemedPrizesQuery.getKey({ input: {} }),
      useLotteryUnredeemedPrizeQuery.getKey({ id: "" }),
    ]) {
      void queryClient.invalidateQueries({ queryKey: key.slice(0, 1) });
    }
  };
};
