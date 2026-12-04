import type { DatabaseRegistration } from "../../../database/registration";
import {
  LotteryBankAccountsRepository,
  LotteryBankTransactionsRepository,
  LotteryCashMovementsRepository,
  LotteryCustomerAdvanceAccountsRepository,
  LotteryCustomerAdvanceTransactionsRepository,
  LotteryPeriodClosesRepository,
  LotterySettlementMarksRepository,
  LotteryUnredeemedPrizesRepository,
} from "./lottery-accounts.repositories";
import {
  LOTTERY_BANK_ACCOUNTS_COLLECTION,
  LotteryBankAccount,
  LotteryBankAccountSchema,
} from "./lottery-bank-account.schema";
import {
  LOTTERY_BANK_TRANSACTIONS_COLLECTION,
  LotteryBankTransaction,
  LotteryBankTransactionSchema,
} from "./lottery-bank-transaction.schema";
import {
  LOTTERY_CASH_MOVEMENTS_COLLECTION,
  LotteryCashMovement,
  LotteryCashMovementSchema,
} from "./lottery-cash-movement.schema";
import {
  LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION,
  LotteryCustomerAdvanceAccount,
  LotteryCustomerAdvanceAccountSchema,
} from "./lottery-customer-advance-account.schema";
import {
  LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION,
  LotteryCustomerAdvanceTransaction,
  LotteryCustomerAdvanceTransactionSchema,
} from "./lottery-customer-advance-transaction.schema";
import {
  LOTTERY_PERIOD_CLOSES_COLLECTION,
  LotteryPeriodClose,
  LotteryPeriodCloseSchema,
} from "./lottery-period-close.schema";
import {
  LOTTERY_SETTLEMENT_MARKS_COLLECTION,
  LotterySettlementMark,
  LotterySettlementMarkSchema,
} from "./lottery-settlement-mark.schema";
import {
  LOTTERY_UNREDEEMED_PRIZES_COLLECTION,
  LotteryUnredeemedPrize,
  LotteryUnredeemedPrizeSchema,
} from "./lottery-unredeemed-prize.schema";

/** 帳戶管理的資料登記:銀行帳戶、銀行交易、現金流水、關帳、結清標記、客戶代墊款帳戶與交易、銀未兌八張模組資料表。 */
export const LOTTERY_ACCOUNTS_REGISTRATION: DatabaseRegistration = {
  key: "lottery-accounts",
  models: [
    {
      name: LotteryBankAccount.name,
      collection: LOTTERY_BANK_ACCOUNTS_COLLECTION,
      schema: LotteryBankAccountSchema,
    },
    {
      name: LotteryBankTransaction.name,
      collection: LOTTERY_BANK_TRANSACTIONS_COLLECTION,
      schema: LotteryBankTransactionSchema,
    },
    {
      name: LotteryCashMovement.name,
      collection: LOTTERY_CASH_MOVEMENTS_COLLECTION,
      schema: LotteryCashMovementSchema,
    },
    {
      name: LotteryPeriodClose.name,
      collection: LOTTERY_PERIOD_CLOSES_COLLECTION,
      schema: LotteryPeriodCloseSchema,
    },
    {
      name: LotterySettlementMark.name,
      collection: LOTTERY_SETTLEMENT_MARKS_COLLECTION,
      schema: LotterySettlementMarkSchema,
    },
    {
      name: LotteryCustomerAdvanceAccount.name,
      collection: LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION,
      schema: LotteryCustomerAdvanceAccountSchema,
    },
    {
      name: LotteryCustomerAdvanceTransaction.name,
      collection: LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION,
      schema: LotteryCustomerAdvanceTransactionSchema,
    },
    {
      name: LotteryUnredeemedPrize.name,
      collection: LOTTERY_UNREDEEMED_PRIZES_COLLECTION,
      schema: LotteryUnredeemedPrizeSchema,
    },
  ],
  repositories: [
    {
      modelName: LotteryBankAccount.name,
      provider: LotteryBankAccountsRepository,
    },
    {
      modelName: LotteryBankTransaction.name,
      provider: LotteryBankTransactionsRepository,
    },
    {
      modelName: LotteryCashMovement.name,
      provider: LotteryCashMovementsRepository,
    },
    {
      modelName: LotteryPeriodClose.name,
      provider: LotteryPeriodClosesRepository,
    },
    {
      modelName: LotterySettlementMark.name,
      provider: LotterySettlementMarksRepository,
    },
    {
      modelName: LotteryCustomerAdvanceAccount.name,
      provider: LotteryCustomerAdvanceAccountsRepository,
    },
    {
      modelName: LotteryCustomerAdvanceTransaction.name,
      provider: LotteryCustomerAdvanceTransactionsRepository,
    },
    {
      modelName: LotteryUnredeemedPrize.name,
      provider: LotteryUnredeemedPrizesRepository,
    },
  ],
  orgDataChecks: [
    {
      key: "lottery-bank-accounts",
      modelName: LotteryBankAccount.name,
      repository: LotteryBankAccountsRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-bank-transactions",
      modelName: LotteryBankTransaction.name,
      repository: LotteryBankTransactionsRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-cash-movements",
      modelName: LotteryCashMovement.name,
      repository: LotteryCashMovementsRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-period-closes",
      modelName: LotteryPeriodClose.name,
      repository: LotteryPeriodClosesRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-settlement-marks",
      modelName: LotterySettlementMark.name,
      repository: LotterySettlementMarksRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-customer-advance-accounts",
      modelName: LotteryCustomerAdvanceAccount.name,
      repository: LotteryCustomerAdvanceAccountsRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-customer-advance-transactions",
      modelName: LotteryCustomerAdvanceTransaction.name,
      repository: LotteryCustomerAdvanceTransactionsRepository,
      ownerField: "orgId",
    },
    {
      key: "lottery-unredeemed-prizes",
      modelName: LotteryUnredeemedPrize.name,
      repository: LotteryUnredeemedPrizesRepository,
      ownerField: "orgId",
    },
  ],
};
