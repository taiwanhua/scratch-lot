import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { HydratedDocument } from "mongoose";

import {
  BaseRepository,
  type RepositoryModel,
} from "../../../database/base.repository";
import { LotteryBankAccount } from "./lottery-bank-account.schema";
import { LotteryBankTransaction } from "./lottery-bank-transaction.schema";
import { LotteryCashMovement } from "./lottery-cash-movement.schema";
import { LotteryCustomerAdvanceAccount } from "./lottery-customer-advance-account.schema";
import { LotteryCustomerAdvanceTransaction } from "./lottery-customer-advance-transaction.schema";
import { LotteryPeriodClose } from "./lottery-period-close.schema";
import { LotterySettlementMark } from "./lottery-settlement-mark.schema";
import { LotteryUnredeemedPrize } from "./lottery-unredeemed-prize.schema";

export type LotteryBankAccountDocument = HydratedDocument<LotteryBankAccount>;
export type LotteryBankTransactionDocument =
  HydratedDocument<LotteryBankTransaction>;
export type LotteryCashMovementDocument = HydratedDocument<LotteryCashMovement>;
export type LotteryCustomerAdvanceAccountDocument =
  HydratedDocument<LotteryCustomerAdvanceAccount>;
export type LotteryCustomerAdvanceTransactionDocument =
  HydratedDocument<LotteryCustomerAdvanceTransaction>;
export type LotteryPeriodCloseDocument = HydratedDocument<LotteryPeriodClose>;
export type LotterySettlementMarkDocument =
  HydratedDocument<LotterySettlementMark>;
export type LotteryUnredeemedPrizeDocument =
  HydratedDocument<LotteryUnredeemedPrize>;

/** 只新增的帳本被要求修改 / 刪除(程式錯誤:記錯一律沖正)。 */
export class AppendOnlyLedgerError extends Error {
  constructor(collection: string) {
    super(`${collection} 只新增:記錯請沖正,不能修改或刪除`);
    this.name = "AppendOnlyLedgerError";
  }
}

/** lottery_bank_accounts(銀行帳戶,專案規格 10.1)。 */
@Injectable()
export class LotteryBankAccountsRepository extends BaseRepository<
  LotteryBankAccount,
  LotteryBankAccountDocument
> {
  constructor(
    @InjectModel(LotteryBankAccount.name)
    model: RepositoryModel<LotteryBankAccount, LotteryBankAccountDocument>,
  ) {
    super(model);
  }
}

/**
 * lottery_bank_transactions(銀行交易,只新增)。修改 / 刪除的方法一律拋錯:
 * 第 17 章「應有現金只由事件加總,不另存可被改寫的數字」—— 帳本本身也不改寫。
 */
@Injectable()
export class LotteryBankTransactionsRepository extends BaseRepository<
  LotteryBankTransaction,
  LotteryBankTransactionDocument
> {
  constructor(
    @InjectModel(LotteryBankTransaction.name)
    model: RepositoryModel<
      LotteryBankTransaction,
      LotteryBankTransactionDocument
    >,
  ) {
    super(model);
  }

  override updateById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOneAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override updateMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOwnAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override hardDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override bulkUpdateByIds(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }
}

/** lottery_cash_movements(現金流水,只新增;寫入唯一入口 `CashLedgerService`)。 */
@Injectable()
export class LotteryCashMovementsRepository extends BaseRepository<
  LotteryCashMovement,
  LotteryCashMovementDocument
> {
  constructor(
    @InjectModel(LotteryCashMovement.name)
    model: RepositoryModel<LotteryCashMovement, LotteryCashMovementDocument>,
  ) {
    super(model);
  }

  override updateById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOneAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override updateMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOwnAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override hardDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override bulkUpdateByIds(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }
}

/**
 * lottery_period_closes(關帳,專案規格 10.4)。**不能重新開帳**:修改 / 刪除的方法一律拋錯
 * (上個月的錯誤用原本的功能在現在更正,報表自動歸「前期更正」)。
 */
@Injectable()
export class LotteryPeriodClosesRepository extends BaseRepository<
  LotteryPeriodClose,
  LotteryPeriodCloseDocument
> {
  constructor(
    @InjectModel(LotteryPeriodClose.name)
    model: RepositoryModel<LotteryPeriodClose, LotteryPeriodCloseDocument>,
  ) {
    super(model);
  }

  override updateById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOneAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override updateMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOwnAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override hardDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override bulkUpdateByIds(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }
}

/** lottery_settlement_marks(已完成單據的結清標記;寫入只經 `SettlementMarks`)。 */
@Injectable()
export class LotterySettlementMarksRepository extends BaseRepository<
  LotterySettlementMark,
  LotterySettlementMarkDocument
> {
  constructor(
    @InjectModel(LotterySettlementMark.name)
    model: RepositoryModel<
      LotterySettlementMark,
      LotterySettlementMarkDocument
    >,
  ) {
    super(model);
  }
}

/** lottery_customer_advance_accounts(客戶代墊款帳戶,專案規格 10.5)。 */
@Injectable()
export class LotteryCustomerAdvanceAccountsRepository extends BaseRepository<
  LotteryCustomerAdvanceAccount,
  LotteryCustomerAdvanceAccountDocument
> {
  constructor(
    @InjectModel(LotteryCustomerAdvanceAccount.name)
    model: RepositoryModel<
      LotteryCustomerAdvanceAccount,
      LotteryCustomerAdvanceAccountDocument
    >,
  ) {
    super(model);
  }
}

/** lottery_customer_advance_transactions(客戶代墊款交易,只新增;記錯用沖正)。 */
@Injectable()
export class LotteryCustomerAdvanceTransactionsRepository extends BaseRepository<
  LotteryCustomerAdvanceTransaction,
  LotteryCustomerAdvanceTransactionDocument
> {
  constructor(
    @InjectModel(LotteryCustomerAdvanceTransaction.name)
    model: RepositoryModel<
      LotteryCustomerAdvanceTransaction,
      LotteryCustomerAdvanceTransactionDocument
    >,
  ) {
    super(model);
  }

  override updateById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOneAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override updateMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override findOwnAndUpdate(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override hardDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override bulkUpdateByIds(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }
}

/**
 * lottery_unredeemed_prizes(銀未兌,客戶回饋 2026-12 B5–B9)。不刪除:記錯用沖正(狀態「已沖正」);
 * 狀態改變只經 `UnredeemedPrizesService` / `UnredeemedPrizeLinks` 的條件更新。
 */
@Injectable()
export class LotteryUnredeemedPrizesRepository extends BaseRepository<
  LotteryUnredeemedPrize,
  LotteryUnredeemedPrizeDocument
> {
  constructor(
    @InjectModel(LotteryUnredeemedPrize.name)
    model: RepositoryModel<
      LotteryUnredeemedPrize,
      LotteryUnredeemedPrizeDocument
    >,
  ) {
    super(model);
  }

  override softDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override hardDeleteById(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }

  override softDeleteMany(): never {
    throw new AppendOnlyLedgerError(this.collectionName);
  }
}
