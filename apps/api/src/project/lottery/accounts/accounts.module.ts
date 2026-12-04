import { Module } from "@nestjs/common";

import { DatabaseModule } from "../../../database/database.module";
import { RealtimeModule } from "../../../realtime/realtime.module";
import { SidebarBadgesModule } from "../../../sidebar-badges/sidebar-badges.module";
import { CashLedgerViewService } from "../cash/cash-ledger-view.service";
import { LotteryCashLedgerResolver } from "../cash/cash-ledger.resolver";
import { CashLedgerService } from "../cash/cash-ledger.service";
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
 */
@Module({
  imports: [DatabaseModule, RealtimeModule, SidebarBadgesModule],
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
  ],
})
export class LotteryAccountsModule {}
