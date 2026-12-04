import type { TenantPurgeRegistration } from "../../database/tenant-purge";
import { LOTTERY_BANK_ACCOUNTS_COLLECTION } from "./lottery-accounts/lottery-bank-account.schema";
import { LOTTERY_BANK_TRANSACTIONS_COLLECTION } from "./lottery-accounts/lottery-bank-transaction.schema";
import { LOTTERY_CASH_MOVEMENTS_COLLECTION } from "./lottery-accounts/lottery-cash-movement.schema";
import { LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION } from "./lottery-accounts/lottery-customer-advance-account.schema";
import { LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION } from "./lottery-accounts/lottery-customer-advance-transaction.schema";
import { LOTTERY_PERIOD_CLOSES_COLLECTION } from "./lottery-accounts/lottery-period-close.schema";
import { LOTTERY_SETTLEMENT_MARKS_COLLECTION } from "./lottery-accounts/lottery-settlement-mark.schema";
import { LOTTERY_UNREDEEMED_PRIZES_COLLECTION } from "./lottery-accounts/lottery-unredeemed-prize.schema";
import { LOTTERY_CASH_POINTS_COLLECTION } from "./lottery-cash-points/lottery-cash-point.schema";
import { LOTTERY_CHECKOUTS_COLLECTION } from "./lottery-checkouts/lottery-checkout.schema";
import { LOTTERY_DEALER_CONTACTS_COLLECTION } from "./lottery-dealers/lottery-dealer-contact.schema";
import { LOTTERY_DEALER_SIGNINS_COLLECTION } from "./lottery-dealers/lottery-dealer-signin.schema";
import { LOTTERY_DEALERS_COLLECTION } from "./lottery-dealers/lottery-dealer.schema";
import { LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION } from "./lottery-dealers/lottery-farm-association-lock.schema";
import { LOTTERY_FARM_ASSOCIATIONS_COLLECTION } from "./lottery-dealers/lottery-farm-association.schema";
import { LOTTERY_RELATIONSHIPS_COLLECTION } from "./lottery-dealers/lottery-relationship.schema";
import { LOTTERY_WHOLESALE_CUSTOMER_LOCKS_COLLECTION } from "./lottery-dealers/lottery-wholesale-customer-lock.schema";
import { LOTTERY_WHOLESALE_CUSTOMERS_COLLECTION } from "./lottery-dealers/lottery-wholesale-customer.schema";
import { LOTTERY_GAMES_COLLECTION } from "./lottery-games/lottery-game.schema";
import { LOTTERY_ALLOCATIONS_COLLECTION } from "./lottery-inventory/lottery-allocation.schema";
import { LOTTERY_BOOKS_COLLECTION } from "./lottery-inventory/lottery-book.schema";
import { LOTTERY_STORE_OPENINGS_COLLECTION } from "./lottery-inventory/lottery-store-opening.schema";
import { LOTTERY_TICKET_EVENTS_COLLECTION } from "./lottery-inventory/lottery-ticket-event.schema";
import { LOTTERY_TICKETS_COLLECTION } from "./lottery-inventory/lottery-ticket.schema";
import { LOTTERY_PURCHASE_RECEIPTS_COLLECTION } from "./lottery-purchases/lottery-purchase-receipt.schema";
import { LOTTERY_REDEMPTIONS_COLLECTION } from "./lottery-redemptions/lottery-redemption.schema";
import { LOTTERY_TICKET_LOCKS_COLLECTION } from "./lottery-redemptions/lottery-ticket-lock.schema";
import { LOTTERY_REQUISITION_LINES_COLLECTION } from "./lottery-requisitions/lottery-requisition-line.schema";
import { LOTTERY_SETTINGS_COLLECTION } from "./lottery-settings/lottery-setting.schema";
import { LOTTERY_STORE_COUNT_MODES_COLLECTION } from "./lottery-settings/lottery-store-count-mode.schema";
import { LOTTERY_STOCKTAKES_COLLECTION } from "./lottery-stocktakes/lottery-stocktake.schema";
import { LOTTERY_SHIFT_PERSON_LOCKS_COLLECTION } from "./lottery-store/lottery-shift-person-lock.schema";
import { LOTTERY_SHIFTS_COLLECTION } from "./lottery-store/lottery-shift.schema";
import { LOTTERY_VAULT_LOCKS_COLLECTION } from "./lottery-store/lottery-vault-lock.schema";
import { LOTTERY_TRANSFER_RECEIPTS_COLLECTION } from "./lottery-transfers/lottery-transfer-receipt.schema";
import { SCHEDULE_ATTENDANCE_PUNCHES_COLLECTION } from "./schedule/schedule-attendance-punch.schema";
import { SCHEDULE_AUTO_RUNS_COLLECTION } from "./schedule/schedule-auto-run.schema";
import { SCHEDULE_CALENDAR_DAYS_COLLECTION } from "./schedule/schedule-calendar-day.schema";
import { SCHEDULE_CHANGES_COLLECTION } from "./schedule/schedule-change.schema";
import { SCHEDULE_DAY_OFF_LOCKS_COLLECTION } from "./schedule/schedule-day-off-lock.schema";
import { SCHEDULE_DAY_OFFS_COLLECTION } from "./schedule/schedule-day-off.schema";
import { SCHEDULE_DEMAND_TEMPLATES_COLLECTION } from "./schedule/schedule-demand-template.schema";
import { SCHEDULE_DEMAND_WEEK_TEMPLATES_COLLECTION } from "./schedule/schedule-demand-week-template.schema";
import { SCHEDULE_DEMANDS_COLLECTION } from "./schedule/schedule-demand.schema";
import { SCHEDULE_ENTRY_LOCKS_COLLECTION } from "./schedule/schedule-entry-lock.schema";
import { SCHEDULE_ENTRIES_COLLECTION } from "./schedule/schedule-entry.schema";
import { SCHEDULE_PERIODS_COLLECTION } from "./schedule/schedule-period.schema";
import { SCHEDULE_RELATIONSHIPS_COLLECTION } from "./schedule/schedule-relationship.schema";
import { SCHEDULE_SETTINGS_COLLECTION } from "./schedule/schedule-setting.schema";
import { SCHEDULE_STAFF_COLLECTION } from "./schedule/schedule-staff.schema";
import { SCHEDULE_TASK_ASSIGNMENTS_COLLECTION } from "./schedule/schedule-task-assignment.schema";

/**
 * 存上傳物件路徑的欄位(清空時找檔案一起刪;同一檔只刪一次):
 * - 打卡照片 = 打卡或補打卡申請的照片(申請本身是表單單據,照片在底座 `form_submissions` 的 values)
 * - 銀未兌的中獎刮刮樂照片(上傳用途 `UNREDEEMED_PRIZE_PHOTO`)
 */
export const PROJECT_TENANT_PURGE_FILE_FIELDS: Readonly<
  Record<string, readonly string[]>
> = {
  [SCHEDULE_ATTENDANCE_PUNCHES_COLLECTION]: ["photoPath"],
  [LOTTERY_UNREDEEMED_PRIZES_COLLECTION]: ["photoPath"],
};

/** 專案的表都帶 `tenantId`(模組資料表),一律依 `tenantId` 刪。 */
const byTenantId = (collection: string): TenantPurgeRegistration => {
  const files = PROJECT_TENANT_PURGE_FILE_FIELDS[collection];
  return {
    collection,
    rule: { by: "tenantId" },
    ...(files === undefined ? {} : { files }),
  };
};

/**
 * 專案 collection 的「清空示範機構時怎麼刪」(`database/tenant-purge.ts`;由 `database.module.ts` 組裝)。
 *
 * 新增專案資料表(`project/database/registrations.ts` 加 model)時在這裡同 PR 加一筆;
 * 沒登記 → `database/tenant-purge.test.ts` 的完整性測試失敗。只能新增的帳本(流水、事件)也照樣刪。
 */
export const PROJECT_TENANT_PURGE_REGISTRATIONS: readonly TenantPurgeRegistration[] =
  [
    LOTTERY_GAMES_COLLECTION,
    LOTTERY_CASH_POINTS_COLLECTION,
    LOTTERY_DEALERS_COLLECTION,
    LOTTERY_DEALER_CONTACTS_COLLECTION,
    LOTTERY_DEALER_SIGNINS_COLLECTION,
    LOTTERY_RELATIONSHIPS_COLLECTION,
    LOTTERY_WHOLESALE_CUSTOMERS_COLLECTION,
    LOTTERY_WHOLESALE_CUSTOMER_LOCKS_COLLECTION,
    LOTTERY_FARM_ASSOCIATIONS_COLLECTION,
    LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION,
    LOTTERY_BOOKS_COLLECTION,
    LOTTERY_TICKETS_COLLECTION,
    LOTTERY_TICKET_EVENTS_COLLECTION,
    LOTTERY_ALLOCATIONS_COLLECTION,
    LOTTERY_STORE_OPENINGS_COLLECTION,
    LOTTERY_BANK_ACCOUNTS_COLLECTION,
    LOTTERY_BANK_TRANSACTIONS_COLLECTION,
    LOTTERY_CASH_MOVEMENTS_COLLECTION,
    LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION,
    LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION,
    LOTTERY_UNREDEEMED_PRIZES_COLLECTION,
    LOTTERY_REQUISITION_LINES_COLLECTION,
    LOTTERY_PURCHASE_RECEIPTS_COLLECTION,
    LOTTERY_TRANSFER_RECEIPTS_COLLECTION,
    LOTTERY_SHIFTS_COLLECTION,
    LOTTERY_SHIFT_PERSON_LOCKS_COLLECTION,
    LOTTERY_VAULT_LOCKS_COLLECTION,
    LOTTERY_SETTINGS_COLLECTION,
    LOTTERY_STORE_COUNT_MODES_COLLECTION,
    LOTTERY_REDEMPTIONS_COLLECTION,
    LOTTERY_TICKET_LOCKS_COLLECTION,
    LOTTERY_STOCKTAKES_COLLECTION,
    LOTTERY_CHECKOUTS_COLLECTION,
    LOTTERY_PERIOD_CLOSES_COLLECTION,
    LOTTERY_SETTLEMENT_MARKS_COLLECTION,
    SCHEDULE_SETTINGS_COLLECTION,
    SCHEDULE_CALENDAR_DAYS_COLLECTION,
    SCHEDULE_DAY_OFFS_COLLECTION,
    SCHEDULE_DAY_OFF_LOCKS_COLLECTION,
    SCHEDULE_DEMANDS_COLLECTION,
    SCHEDULE_DEMAND_TEMPLATES_COLLECTION,
    SCHEDULE_DEMAND_WEEK_TEMPLATES_COLLECTION,
    SCHEDULE_PERIODS_COLLECTION,
    SCHEDULE_STAFF_COLLECTION,
    SCHEDULE_ENTRIES_COLLECTION,
    SCHEDULE_ENTRY_LOCKS_COLLECTION,
    SCHEDULE_RELATIONSHIPS_COLLECTION,
    SCHEDULE_TASK_ASSIGNMENTS_COLLECTION,
    SCHEDULE_CHANGES_COLLECTION,
    SCHEDULE_AUTO_RUNS_COLLECTION,
    SCHEDULE_ATTENDANCE_PUNCHES_COLLECTION,
  ].map((collection) => byTenantId(collection));
