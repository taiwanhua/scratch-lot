import { LOTTERY_PORTABLE_LOOKUP_PROVIDERS } from "@repo/domain/project/lottery";

import type { LookupProviderRegistration } from "../forms/lookup-provider-registration";
import { LotteryBankAccountsRepository } from "./database/lottery-accounts/lottery-accounts.repositories";
import { LotteryCashPointsRepository } from "./database/lottery-cash-points/lottery-cash-points.repository";
import {
  LotteryDealerContactsRepository,
  LotteryDealersRepository,
  LotteryWholesaleCustomersRepository,
} from "./database/lottery-dealers/lottery-dealers.repository";
import { LotteryGamesRepository } from "./database/lottery-games/lottery-games.repository";
import { LotteryBooksRepository } from "./database/lottery-inventory/lottery-inventory.repository";
import { LotteryRedemptionsRepository } from "./database/lottery-redemptions/lottery-redemptions.repository";
import { LotteryShiftsRepository } from "./database/lottery-store/lottery-shifts.repository";

/**
 * 專案登記的 lookup 來源(`docs/modules/forms.md`「專案登記的來源」;STRUCT-12 api 的固定入口之一,
 * 只由 `database/database.module.ts` 組裝)。帶入、引用、lookup 選項都能選它們。
 *
 * 新增一個來源:先在 `project/database/registrations.ts` 登記資料表與 repository,再在這裡加一筆:
 *
 * ```ts
 * {
 *   declaration: {
 *     key: "lottery_game", // 前綴 = 資料表名第一段(lottery_games)
 *     name: "遊戲",
 *     permission: "lottery.view", // null = 在可見範圍內公開
 *     fields: { title: { type: "text", label: "遊戲名稱" }, bookAmount: { type: "number" } },
 *     filterFields: ["enabled"],
 *     labelField: "title",
 *   },
 *   repositoryToken: LotteryGamesRepository,
 * }
 * ```
 *
 * repository 必須是專案資料登記裡的(拿底座的 → 起不來);查詢由底座經 BaseRepository 組,不能自訂。
 */
export const PROJECT_LOOKUP_PROVIDERS: readonly LookupProviderRegistration[] = [
  {
    // 遊戲(專案規格 5.1;`docs/modules/project/master-data.md`「lookup 來源」)。
    // 「只列販售中」由使用它的表單定義帶固定條件 `filter: { status: "on_sale" }`:底座不讓專案改寫查詢,
    // 而依值取回(已存單據的現名解析)仍要讀得到後來停售的遊戲
    declaration: {
      key: "lottery_game",
      name: "遊戲",
      permission: null,
      fields: {
        name: { type: "text", label: "遊戲名稱" },
        gameCode: { type: "text", label: "遊戲代號" },
        unitPrice: { type: "number", label: "單張金額" },
        ticketsPerBook: { type: "number", label: "整本張數" },
        bookPrice: { type: "number", label: "整本金額" },
        defaultRate: { type: "number", label: "預設批購金額率" },
      },
      filterFields: ["status"],
      labelField: "name",
      keywordFields: ["name", "gameCode"],
      // 受管表單(叫貨單、進貨單)可以帶「只列販售中」交付;種子組裝讀同一份常數
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_game,
    },
    repositoryToken: LotteryGamesRepository,
  },
  {
    // 經銷商(專案規格 5.2;`docs/modules/project/dealers.md`「lookup 來源」):名稱、證號、類型;
    // 可篩 status(active / suspended / terminated)、type(a / b)。範圍照可見範圍
    declaration: {
      key: "lottery_dealer",
      name: "經銷商",
      permission: null,
      fields: {
        name: { type: "text", label: "姓名" },
        licenseNo: { type: "text", label: "證號" },
        type: { type: "text", label: "類型" },
      },
      filterFields: ["status", "type"],
      labelField: "name",
      keywordFields: ["name", "licenseNo"],
      // 進貨單的批購甲類(type = a、營業中)跟著受管表單交付
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_dealer,
    },
    repositoryToken: LotteryDealersRepository,
  },
  {
    // 關係人(專案規格 5.3;`docs/modules/project/dealers.md`):進貨單的批購受託人。
    // 固定條件 `status: "active"`、`roles: "trustee"`(身分多選,陣列等值 = 含受託人);「是這位甲類的受託人」
    // 由進貨單送出前檢查(關聯在 `lottery_relationships`,lookup 不能 join)。範圍照可見範圍。
    // 不放手機:關係人的聯絡資訊是欄位級權限(`dealers.contacts.show-contact-info`),lookup 不分權限,一律不露出
    declaration: {
      key: "lottery_dealer_contact",
      name: "關係人",
      permission: null,
      fields: {
        name: { type: "text", label: "姓名" },
      },
      filterFields: ["status", "roles"],
      labelField: "name",
      keywordFields: ["name"],
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_dealer_contact,
    },
    repositoryToken: LotteryDealerContactsRepository,
  },
  {
    // 本(專案規格 7.1;`docs/modules/project/inventory.md`「lookup 來源」):調貨單選本用(B2d 連動篩選)。
    // 「在某店」= `holderOrgIds`(持有這本任何一張的分店,以表單的分店欄位換值);
    // 「未被鎖定」= 固定條件 `lockedTicketCount: 0`;只列正常的本 = `status: "normal"`。範圍照可見範圍 + 共用
    declaration: {
      key: "lottery_book",
      name: "本",
      permission: null,
      fields: {
        bookKey: { type: "text", label: "本編號" },
        gameCode: { type: "text", label: "遊戲代號" },
        bookNo: { type: "text", label: "本號" },
        lastTicketNo: { type: "text", label: "迄號" },
      },
      filterFields: [
        "gameId",
        "orgId",
        "holderOrgIds",
        "lockedTicketCount",
        "status",
      ],
      labelField: "bookKey",
      keywordFields: ["bookKey", "bookNo"],
      // 調貨單明細的本(只列正常的)跟著受管表單交付
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_book,
    },
    repositoryToken: LotteryBooksRepository,
  },
  {
    // 銀行帳戶(專案規格 10.1;`docs/modules/project/accounts.md`「lookup 來源」):戶名 + 帳號末 5 碼。
    // 「只列使用中」由使用它的表單帶固定條件 `filter: { status: "active" }`(同遊戲的販售中);
    // 依單據的分店篩:`filter: { usableBy: { var: <分店欄位> } }` 只列使用組織包含那家分店的(資料共用)
    declaration: {
      key: "lottery_bank_account",
      name: "銀行帳戶",
      permission: null,
      fields: {
        label: { type: "text", label: "帳戶" },
        accountName: { type: "text", label: "戶名" },
        bankCode: { type: "text", label: "銀行代碼" },
        branchName: { type: "text", label: "分行" },
      },
      filterFields: ["status", "usableBy"],
      labelField: "label",
      keywordFields: ["label", "accountName"],
      sharedToFilter: "usableBy",
      // 進貨單的扣款帳戶(只列使用中)跟著受管表單交付
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_bank_account,
    },
    repositoryToken: LotteryBankAccountsRepository,
  },
  {
    // 兌獎紀錄(專案規格 6.5、8.2;`docs/modules/project/store.md`「兌獎」):進貨單勾選這次拿去兌獎的。
    // 「只列店內持有」= 固定條件 `status: "in_store"`;「只列進貨分店的」由替換新增頁的清單與送出前檢查負責
    // (`orgId` 連動條件不可攜)。中獎金額以 `prizeAmount` 帶入。範圍照可見範圍
    declaration: {
      key: "lottery_redemption",
      name: "兌獎紀錄",
      permission: null,
      fields: {
        ticketLabel: { type: "text", label: "刮刮樂" },
        prizeAmount: { type: "number", label: "中獎金額" },
      },
      filterFields: ["status", "orgId"],
      labelField: "ticketLabel",
      keywordFields: ["ticketLabel"],
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_redemption,
    },
    repositoryToken: LotteryRedemptionsRepository,
  },
  {
    // 收銀班次(專案規格 6.6;`docs/modules/project/store.md`「撤銷售出申請與現金更正單」):撤銷售出申請的
    // 退款班次、現金更正單的位置 / 歸屬班次。顯示欄 = 開班時存的 `label`(收銀點 · 負責人 開班時間);
    // 「本店的班」是送出前檢查(`orgId` 連動篩選不可攜);讀取要 `store.view`,範圍照可見範圍。
    // 依操作者的預設值 = 操作者自己開著的班(同 `lotteryStoreShiftOptions` 的 `mine`:沒結帳、開班的人是自己);
    // 現金更正單的「班次」以預設值條件 `orgId = 分店` 取那家店的
    declaration: {
      key: "lottery_shift",
      name: "收銀班次",
      permission: "store.view",
      fields: {
        label: { type: "text", label: "班次" },
        openedAt: { type: "datetime", label: "開班時間" },
      },
      filterFields: ["orgId", "cashPointId"],
      labelField: "label",
      keywordFields: ["label"],
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_shift,
      defaultForOperator: {
        operatorField: "openedBy",
        where: { closedAt: null },
        latestBy: "openedAt",
      },
    },
    repositoryToken: LotteryShiftsRepository,
  },
  {
    // 收銀點(專案規格 5.5;`docs/modules/project/store.md`「撤銷售出申請」):撤銷售出申請明細列的收銀點
    // (依遊戲 + 張數 = 挑哪一台的已售·未對號;依張號 = 刷退票的那一台,張數店規格 5.7、7.3)。
    // 「本店的收銀點」是送出前檢查(`orgId` 連動篩選不可攜);讀取要 `store.view`,範圍照可見範圍
    declaration: {
      key: "lottery_cash_point",
      name: "收銀點",
      permission: "store.view",
      fields: {
        name: { type: "text", label: "收銀點" },
      },
      filterFields: ["orgId", "enabled"],
      labelField: "name",
      keywordFields: ["name"],
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_cash_point,
    },
    repositoryToken: LotteryCashPointsRepository,
  },
  {
    // 批售客戶(專案規格 21.2;`docs/modules/project/dealers.md`「lookup 來源」):批售單的批售客戶。
    // 顯示欄 = 寫入時存的 `label`(「店名 · 電話」,沒填電話只有店名);固定條件 `status: "active"`(只列往來中)
    // 由使用它的表單帶(同遊戲的販售中)。範圍照可見範圍 + 共用
    declaration: {
      key: "lottery_wholesale_customer",
      name: "批售客戶",
      permission: null,
      fields: {
        label: { type: "text", label: "批售客戶" },
        storeName: { type: "text", label: "店名" },
        phone: { type: "text", label: "電話" },
        licenseNo: { type: "text", label: "證號" },
        contactName: { type: "text", label: "聯絡人" },
      },
      filterFields: ["status"],
      labelField: "label",
      keywordFields: ["label", "licenseNo", "contactName"],
      portable: LOTTERY_PORTABLE_LOOKUP_PROVIDERS.lottery_wholesale_customer,
    },
    repositoryToken: LotteryWholesaleCustomersRepository,
  },
];
