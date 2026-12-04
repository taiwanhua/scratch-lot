import {
  printButtonWorld,
  printingModule,
} from "@/test/msw/print-button-handlers";
import { dealersModules } from "@/test/msw/project/dealers-fixtures";
import { dealersWorld } from "@/test/msw/project/dealers-handlers";
import { farmAssociationModules } from "@/test/msw/project/farm-associations-fixtures";
import { farmAssociationsWorld } from "@/test/msw/project/farm-associations-handlers";
import {
  ALL_ACCOUNTS_PERMISSIONS,
  accountsModules,
} from "@/test/msw/project/lottery/accounts-fixtures";
import { accountsWorld } from "@/test/msw/project/lottery/accounts-handlers";
import {
  checkoutFormWorld,
  checkoutWorkflowWorld,
} from "@/test/msw/project/lottery/checkout-form-fixtures";
import { checkoutWorld } from "@/test/msw/project/lottery/checkout-handlers";
import { customerAdvanceWorld } from "@/test/msw/project/lottery/customer-advance-handlers";
import { dailyCloseWorld } from "@/test/msw/project/lottery/daily-close-handlers";
import {
  ALL_INVENTORY_PERMISSIONS,
  inventoryModules,
} from "@/test/msw/project/lottery/inventory-fixtures";
import { inventoryWorld } from "@/test/msw/project/lottery/inventory-handlers";
import { lotterySettingsModules } from "@/test/msw/project/lottery/lottery-settings-fixtures";
import { lotterySettingsWorld } from "@/test/msw/project/lottery/lottery-settings-handlers";
import {
  masterDataModules,
  masterDataOrgs,
} from "@/test/msw/project/lottery/master-data-fixtures";
import { masterDataWorld } from "@/test/msw/project/lottery/master-data-handlers";
import { openingPageModule } from "@/test/msw/project/lottery/opening-fixtures";
import {
  type OpeningScanResult,
  openingCandidate,
  openingWorld,
} from "@/test/msw/project/lottery/opening-handlers";
import {
  purchaseFormWorld,
  purchaseModules,
} from "@/test/msw/project/lottery/purchase-fixtures";
import { purchaseWorld } from "@/test/msw/project/lottery/purchase-handlers";
import { purchaseList } from "@/test/msw/project/lottery/purchasing-data-fixtures";
import {
  purchasingModules,
  requisitionFormWorld,
} from "@/test/msw/project/lottery/purchasing-fixtures";
import { purchasingWorld } from "@/test/msw/project/lottery/purchasing-handlers";
import { receiptLinksHandlers } from "@/test/msw/project/lottery/receipt-links-handlers";
import { redemptionWorld } from "@/test/msw/project/lottery/redemption-handlers";
import { reportsWorld } from "@/test/msw/project/lottery/reports-handlers";
import {
  stocktakeFormWorld,
  stocktakeWorkflowWorld,
} from "@/test/msw/project/lottery/stocktake-form-fixtures";
import { stocktakeWorld } from "@/test/msw/project/lottery/stocktake-handlers";
import { storeModules } from "@/test/msw/project/lottery/store-fixtures";
import { storeFormsWorld } from "@/test/msw/project/lottery/store-forms-fixtures";
import { storeWorld } from "@/test/msw/project/lottery/store-handlers";
import { storeSalesWorld } from "@/test/msw/project/lottery/store-sales-handlers";
import {
  transferFormWorld,
  transferModules,
} from "@/test/msw/project/lottery/transfer-fixtures";
import {
  transferWorld,
  withoutSettlementHandler,
} from "@/test/msw/project/lottery/transfer-handlers";
import {
  wholesaleFormWorld,
  wholesaleModules,
} from "@/test/msw/project/lottery/wholesale-fixtures";
import { wholesaleWorld } from "@/test/msw/project/lottery/wholesale-handlers";
import { scheduleAttendanceWorld } from "@/test/msw/project/schedule-attendance-handlers";
import { scheduleCalendarWorld } from "@/test/msw/project/schedule-calendar-handlers";
import { scheduleDayOffsWorld } from "@/test/msw/project/schedule-day-offs-handlers";
import {
  makeupPunchFormWorld,
  makeupPunchWorkflowWorld,
} from "@/test/msw/project/schedule-makeup-punch-fixtures";
import { scheduleModules } from "@/test/msw/project/schedule-module-fixtures";
import { myChanges } from "@/test/msw/project/schedule-my-fixtures";
import {
  type ScheduleMyWorldOptions,
  scheduleMyWorld,
} from "@/test/msw/project/schedule-my-handlers";
import {
  type ScheduleRosterWorldOptions,
  scheduleRosterWorld,
} from "@/test/msw/project/schedule-roster-handlers";
import { scheduleSettingsWorld } from "@/test/msw/project/schedule-settings-handlers";
import {
  supportRequestFormWorld,
  supportRequestWorkflowWorld,
} from "@/test/msw/project/schedule-support-request-fixtures";
import { wholesaleCustomerModules } from "@/test/msw/project/wholesale-customers-fixtures";
import { wholesaleCustomersWorld } from "@/test/msw/project/wholesale-customers-handlers";

import type { ProjectMockWorld } from "../mock-world-source";

/**
 * 排班表的檢核情境(看檢核面板與發布的三種確認視窗用):網址加 `?rosterCheck=reminders` / `clear`
 * 換檢核結果(預設 1 項限制 + 提醒),`?rosterPublished=1` 這個月一開始就已發布。
 * 自動排班:`?rosterAutoRun=ran` 一開始就有一次自動排班(檢核面板的摘要)、`running` 別人的自動排班執行中;
 * `?rosterEmpty=1` 這個月沒有人力需求(套用範本 / 自動排班的空狀態)。
 */
const rosterOptions = (): ScheduleRosterWorldOptions => {
  const params = new URLSearchParams(globalThis.location.search);
  const check = params.get("rosterCheck");
  return {
    ...(check === "reminders" || check === "clear" ? { check } : {}),
    isPublished: params.get("rosterPublished") === "1",
    hasAutoRun: params.get("rosterAutoRun") === "ran",
    autoRunning: params.get("rosterAutoRun") === "running",
    isEmpty: params.get("rosterEmpty") === "1",
  };
};

/** 我的班表:`?myBothDots=1` 在 11/4(缺下班卡)加一筆異動,看紅點與金點並排。 */
const myOptions = (): ScheduleMyWorldOptions => {
  const params = new URLSearchParams(globalThis.location.search);
  if (params.get("myBothDots") !== "1") {
    return {};
  }
  const changes = myChanges();
  return {
    changes: [
      ...changes,
      ...changes.slice(0, 1).map((change) => ({
        ...change,
        id: "change-1104",
        date: "2026-11-04",
      })),
    ],
  };
};

/**
 * 專案的 mock world:專案新增的模組在此登記 mock 模式的模組清單與假 api,底座更新不會動到這份。
 *
 * - `modules`:該視角側欄要多出的模組(與 seed 宣告一致,權限給滿才點得到每一頁)
 * - `handlers`:專案頁的假 api,夾具取自 `src/test/msw/project/`(與元件測試共用)
 */
/** 期初建檔頁刷到的本(556 好運 100 張)。 */
const scanOf = (bookNo: string, topTicketNo: string): OpeningScanResult => ({
  __typename: "LotteryOpeningScanPayload",
  bookNo,
  topTicketNo,
  hasGameCode: true,
  candidates: [openingCandidate()],
});

/**
 * 期初建檔頁(Figma OP-01–05):刷這幾個碼看本卡的三種情況 ——
 * `556-056601-047` 拆過的本(001–046 預先標導入前已賣出)、`556-056602-001` 原封的本、
 * `556-056603-047` 迄號填 101 時多出 ② 標跳號。分放有兩個收銀點可以選。
 */
const openingHandlers = () =>
  openingWorld({
    permissions: ALL_INVENTORY_PERMISSIONS,
    nameOf: (orgId) =>
      [
        ...Object.values(masterDataOrgs),
        { id: "org-store", name: "A-2 台北分店" },
      ].find((org) => org.id === orgId)?.name ?? orgId,
    scans: {
      "556-056601-047": scanOf("0056601", "047"),
      "556-056602-001": scanOf("0056602", "001"),
      "556-056603-047": scanOf("0056603", "047"),
    },
    cashPoints: [
      { id: "cp-counter", name: "店內櫃台" },
      { id: "cp-outside", name: "店外攤位" },
    ],
  }).handlers;

/** 店面管理的看板 + 銷售(同一份看板狀態)。 */
const storeAndSalesHandlers = () => {
  const store = storeWorld();
  return [
    ...store.handlers,
    ...storeSalesWorld({ board: store.state }).handlers,
  ];
};

export const projectMockWorld: ProjectMockWorld = {
  // 檔案管理、經銷商管理:權限給滿(經銷商兩個批購基準日的欄位級權限也有),各分頁都看得到;
  // 班表管理(群組 + 四個子模組,權限給滿);帳戶管理、庫存管理(權限給滿)
  modules: () => [
    ...masterDataModules(),
    // 刮刮樂設定(權限給滿)
    ...lotterySettingsModules(),
    ...dealersModules(),
    ...wholesaleCustomerModules(),
    ...farmAssociationModules(),
    ...scheduleModules(),
    ...accountsModules(),
    ...purchasingModules(),
    ...purchaseModules(),
    ...transferModules(),
    ...wholesaleModules(),
    ...inventoryModules(),
    // 期初建檔頁(隱藏頁,庫存 [期初建檔] 進去)
    openingPageModule(),
    // 店面管理(表單模組,權限給滿)
    ...storeModules(),
    // 58mm 單據的 [列印] / [補印](`api.printing`;底座 mock 沒有給)
    printingModule(["api.printing.print", "api.printing.reprint"]),
  ],
  handlers: () => [
    ...masterDataWorld().handlers,
    // 刮刮樂設定:中山店是轉換中(看得到 [取消轉換] 與變更紀錄)
    ...lotterySettingsWorld({
      storeModes: { "org-ls-zhongshan": "converting" },
      unmatchedStores: ["org-ls-zhongshan"],
    }).handlers,
    ...dealersWorld().handlers,
    ...wholesaleCustomersWorld().handlers,
    ...farmAssociationsWorld().handlers,
    ...scheduleSettingsWorld().handlers,
    ...scheduleCalendarWorld().handlers,
    ...scheduleDayOffsWorld().handlers,
    // 我的班表 → 班表分頁:今天固定 2026-11-05(SC-01 的示範資料);`?myBothDots=1` 讓 11/4 同時缺卡又有異動
    ...scheduleMyWorld(myOptions()).handlers,
    // 調貨單:收付端點由這裡一個 handler 回(調貨單兩邊 + 其他單據照帳戶管理夾具),帳戶管理那一個拿掉
    ...transferWorld({ settlement: "all" }).handlers,
    // 批售單:列表、新增頁選項、檢視內容(收付端點由上面的調貨單那一個一起回)
    ...wholesaleWorld({ settlement: "none" }).handlers,
    ...withoutSettlementHandler(accountsWorld().handlers),
    // 帳戶管理的客戶代墊款分頁與詳情(看板 [客戶代墊款 ▾] 的帳戶選單由上面的店面那一個回)
    ...customerAdvanceWorld({
      permissions: ALL_ACCOUNTS_PERMISSIONS,
      withOptions: false,
    }).handlers,
    ...scheduleRosterWorld(rosterOptions()).handlers,
    // 出勤紀錄:依分店(日)/ 依人員(月)的示範資料(SC-11 / SC-12)、改對應排班、補打卡的對應排班下拉
    ...scheduleAttendanceWorld().handlers,
    // 採購清單的分店換成底座 mock 組織樹上的兩個組織(分店名稱由組織樹解出)
    ...purchasingWorld({
      purchaseList: purchaseList({
        storeA: { id: "org-store" },
        storeB: { id: "org-content" },
      }),
    }).handlers,
    ...inventoryWorld().handlers,
    ...openingHandlers(),
    ...purchaseWorld().handlers,
    // 店面管理的看板:中山店三個收銀點(Figma ST-01;不管看哪家店都回這份);
    // 銷售、展開卡片、拆本、移櫃共用同一份看板狀態(售出後本班已售跟著變)
    ...storeAndSalesHandlers(),
    // 兌獎:[最近兌獎]、兌獎紀錄分頁、進貨單新增頁的兌獎區(Figma ST-38b / ST-40 / PU-05)
    ...redemptionWorld().handlers,
    // 盤點:盤點頁(Figma ST-13)、差異核對、補登售出、盤點紀錄(ST-29)、盤點確認申請檢視頁(ST-30)
    ...stocktakeWorld().handlers,
    // 交班結帳:交班精靈(Figma ST-17a–19b)、班次結帳歷史紀錄(ST-27)、結帳確認申請檢視頁(ST-28a)
    ...checkoutWorld().handlers,
    // 日結 / 存銀行:看板頂部上次日結(ST-01)、日結精靈(ST-21–25b)、存銀行(ST-26a);日結檢視頁 C-0043(ST-28b)
    ...dailyCloseWorld().handlers,
    // 店面管理的撤銷售出 / 現金更正分頁(Figma ST-31a / ST-32a 的列)與退款班次的選項
    ...storeFormsWorld().handlers,
    // 58mm 單據的 [列印]:可選的印表機(一台,可以試自動列印與補印)、已印次數、補印原因、建立工作;
    // 查工作沿用印表機管理那一個(每個操作只能有一個 handler)
    // 58mm 單據 QR code 的頁面路由
    ...receiptLinksHandlers(),
    // 輸出報表:營運報表(Figma RE-01–RE-04 的示範數字,9 月已關帳)、班次結帳歷史報表(RE-05 的兩列)
    ...reportsWorld().handlers,
    ...printButtonWorld().handlers.filter(
      ({ info }) => info.operationName !== "PrintJob",
    ),
  ],
  // 排班作業 → 支援需求單:表單、三筆提交與審核中那一筆的流程(併進底座的表單執行端 / 審核流程 world);
  // 叫貨、採購單 → 叫貨單:表單與五筆提交(草稿、審核中、待購買、已進貨、已調貨);
  // 進貨單:表單與四筆提交(草稿、審核中、已完成待退、已完成已結清);
  // 調貨單:表單與四筆提交(草稿、第一關出貨確認、第二關點收、已完成);
  // 批售單:表單與四筆提交(草稿、從帳戶入帳審核中、收到錢再核准審核中、已完成);
  // 出勤紀錄 → 補打卡申請:表單與兩筆審核中(一筆對應的排班已被刪除);
  // 店面管理:撤銷售出申請、現金更正單的定義(列表走專用查詢,沒有提交);盤點確認申請與一筆審核中(ST-30)
  formRuntime: () => {
    const support = supportRequestFormWorld();
    const makeup = makeupPunchFormWorld();
    const requisition = requisitionFormWorld();
    const purchase = purchaseFormWorld();
    const transfer = transferFormWorld();
    const wholesale = wholesaleFormWorld();
    const store = storeFormsWorld().runtime;
    const stocktake = stocktakeFormWorld();
    const checkout = checkoutFormWorld();
    return {
      moduleForms: [
        ...(support.moduleForms ?? []),
        ...(makeup.moduleForms ?? []),
        ...(requisition.moduleForms ?? []),
        ...(purchase.moduleForms ?? []),
        ...(transfer.moduleForms ?? []),
        ...(wholesale.moduleForms ?? []),
        ...(store.moduleForms ?? []),
        ...(stocktake.moduleForms ?? []),
        ...(checkout.moduleForms ?? []),
      ],
      versions: {
        ...support.versions,
        ...makeup.versions,
        ...requisition.versions,
        ...purchase.versions,
        ...transfer.versions,
        ...wholesale.versions,
        ...store.versions,
        ...stocktake.versions,
        ...checkout.versions,
      },
      submissions: [
        ...(support.submissions ?? []),
        ...(makeup.submissions ?? []),
        ...(requisition.submissions ?? []),
        ...(purchase.submissions ?? []),
        ...(transfer.submissions ?? []),
        ...(wholesale.submissions ?? []),
        ...(stocktake.submissions ?? []),
        ...(checkout.submissions ?? []),
      ],
      fieldOptions: { ...store.fieldOptions, ...support.fieldOptions },
      listColumns: {
        ...support.listColumns,
        ...requisition.listColumns,
        ...purchase.listColumns,
        ...transfer.listColumns,
      },
      listBuiltin: {
        ...support.listBuiltin,
        ...requisition.listBuiltin,
        ...purchase.listBuiltin,
        ...transfer.listBuiltin,
      },
    };
  },
  // 支援需求單、補打卡申請、盤點確認申請、結帳確認申請各自審核中的流程實例與待審任務
  workflowRuntime: () => {
    const support = supportRequestWorkflowWorld();
    const makeup = makeupPunchWorkflowWorld();
    const stocktake = stocktakeWorkflowWorld();
    const checkout = checkoutWorkflowWorld();
    return {
      instances: [
        ...support.instances,
        ...makeup.instances,
        ...stocktake.instances,
        ...checkout.instances,
      ],
      tasks: [
        ...support.tasks,
        ...makeup.tasks,
        ...stocktake.tasks,
        ...checkout.tasks,
      ],
    };
  },
};
