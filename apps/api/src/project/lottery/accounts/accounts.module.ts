import { Module } from "@nestjs/common";

import { DatabaseModule } from "../../../database/database.module";
import { RealtimeModule } from "../../../realtime/realtime.module";
import { SidebarBadgesModule } from "../../../sidebar-badges/sidebar-badges.module";
import { StorageModule } from "../../../storage/storage.module";
import { CashLedgerViewService } from "../cash/cash-ledger-view.service";
import { LotteryCashLedgerResolver } from "../cash/cash-ledger.resolver";
import { CashLedgerService } from "../cash/cash-ledger.service";
import { TicketLocks } from "../redemption/ticket-locks";
import { SettlementLedger } from "../settlement/settlement-ledger";
import { SettlementMarks } from "../settlement/settlement-marks";
import { LotterySettlementResolver } from "../settlement/settlement.resolver";
import { SettlementService } from "../settlement/settlement.service";
import { StoreVaultGuard } from "../store/store-vault-guard";
import { AccountNames } from "./account-names";
import { AccountsAccess } from "./accounts-access";
import { AccountsBadge } from "./accounts-badge";
import { LotteryBankAccountsResolver } from "./accounts.resolver";
import { BankAccountsService } from "./bank-accounts.service";
import { BankTransactionsService } from "./bank-transactions.service";
import { CustomerAdvanceLedger } from "./customer-advance-ledger";
import { LotteryCustomerAdvancesResolver } from "./customer-advances.resolver";
import { CustomerAdvancesService } from "./customer-advances.service";
import { PeriodLock } from "./period-lock";
import { UnredeemedPrizeBalances } from "./unredeemed-prize-balances";
import { UnredeemedPrizeLinks } from "./unredeemed-prize-links";
import { LotteryUnredeemedPrizesResolver } from "./unredeemed-prizes.resolver";
import { UnredeemedPrizesService } from "./unredeemed-prizes.service";

/**
 * 帳戶管理(`accounts`,專案規格第 9 章、10.1–10.3;正本 `docs/modules/project/accounts.md`):
 * 銀行帳戶與交易、即時現金帳與現金流水、收付機制、待結清款項與側欄數字。
 *
 * 匯出給其他刮刮樂功能:`CashLedgerService`(現金流水寫入的唯一入口)、`SettlementLedger`
 * (作廢 / 駁回守門 `settlementClearedGuard` 要 inject 它)、`SettlementService`、`BankTransactionsService`、
 * `PeriodLock`(「不能選已關帳月份」的唯一檢查 `assertPeriodOpen`;店面的退款班次、現金更正位置、開班選的排班)、
 * `AccountsAccess`(關帳分頁的權限)、`StoreVaultGuard`(從小金庫拿錢不能超過應有:出庫、開班領零用金、存銀行、
 * 日結,以及收付從小金庫付現;同一個守門文件序列化)、`CustomerAdvanceLedger`(客戶代墊款交易:交班結帳核准、
 * 看板收回 / 支付)。
 *
 * 銀未兌(客戶回饋 2026-12 B5–B9)也在這裡:刮刮樂編號的票號鎖與店面兌獎共用 `TicketLocks`(B7),
 * 銀行沖正掛銀未兌的交易時由 `UnredeemedPrizeLinks` 同步狀態;`UnredeemedPrizeBalances`(某個時點還沒領獎的)
 * 匯出給營運報表與關帳快照。
 */
@Module({
  imports: [DatabaseModule, RealtimeModule, SidebarBadgesModule, StorageModule],
  providers: [
    AccountsAccess,
    AccountNames,
    CashLedgerService,
    CashLedgerViewService,
    SettlementLedger,
    SettlementMarks,
    StoreVaultGuard,
    BankTransactionsService,
    BankAccountsService,
    SettlementService,
    LotteryBankAccountsResolver,
    LotteryCashLedgerResolver,
    LotterySettlementResolver,
    CustomerAdvanceLedger,
    CustomerAdvancesService,
    LotteryCustomerAdvancesResolver,
    AccountsBadge,
    PeriodLock,
    TicketLocks,
    UnredeemedPrizeLinks,
    UnredeemedPrizeBalances,
    UnredeemedPrizesService,
    LotteryUnredeemedPrizesResolver,
  ],
  exports: [
    AccountsAccess,
    PeriodLock,
    CashLedgerService,
    SettlementLedger,
    SettlementMarks,
    SettlementService,
    BankTransactionsService,
    StoreVaultGuard,
    CustomerAdvanceLedger,
    UnredeemedPrizeBalances,
  ],
})
export class LotteryAccountsModule {}
