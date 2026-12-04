import type { UrlStateInventory } from "../module-page-registry";

/**
 * 專案頁面的網址狀態盤點(REACT-14 入口清單;底座的在 `app/base/url-state-inventory.ts`,不必動)。
 * 登記 `module-pages.ts` 的每一個固定頁、每個表單模組客製過(或套了根組織守門)的頁,以及 `page-replacements.ts` 換掉的底座頁
 * (換掉之後的頁放進網址的 key 以這裡為準):頁面 key → 這一頁以 `useUrlState` 放進網址的 key。
 */
export const projectUrlStateInventory: UrlStateInventory = {
  // 檔案管理:分頁、遊戲篩選、收銀點頁碼、編輯中的收銀點;遊戲詳情的分頁
  "master-data": ["tab", "games", "cashPoints", "edit"],
  "master-data.games.view-page": ["tab"],
  "master-data.games.create-page": [],
  "master-data.games.edit-page": [],
  // 經銷商管理:列表的分頁與篩選(五個分頁共用 `list`)、詳情頁的分頁;新增 / 編輯頁沒有
  dealers: ["tab", "list"],
  "dealers.view-page": ["tab"],
  "dealers.create-page": [],
  "dealers.edit-page": [],
  "dealers.contacts.view-page": [],
  "dealers.contacts.create-page": [],
  "dealers.contacts.edit-page": [],
  "dealers.wholesale-customers.view-page": ["tab"],
  "dealers.wholesale-customers.create-page": [],
  "dealers.wholesale-customers.edit-page": [],
  "dealers.farm-associations.view-page": ["tab"],
  "dealers.farm-associations.create-page": [],
  "dealers.farm-associations.edit-page": [],
  // 輸出報表:選的報表、條件(期間、分店、其他條件)、預覽(開著沒、第幾個工作表)
  // 班表管理:頁內分頁 `tab`;排班人員篩選 `joined`;規則 / 行事曆 / 畫休總覽的分店 `org`;
  // 行事曆 / 畫休總覽的月份 `month`;我的班表(班表 / 我的畫休分頁)的月份 `month` 與 `[月曆 | 條列]` `view`;畫休總覽的篩選 `dayOffFilter`;
  // 支援需求單的篩選 `support`、右側打開的那一筆 `detail`、詳情看的修訂 `revision`
  "schedule.my": ["tab", "month", "view"],
  "schedule.settings": ["tab", "joined", "org"],
  "schedule.manage": [
    "tab",
    "org",
    "month",
    "dayOffFilter",
    "support",
    "detail",
    "revision",
    "view",
  ],
  // 出勤紀錄:頁內分頁 `tab`;依人員(月)的月份 `month`、人 `person`;依分店(日)的分店 `org`、日期 `date`、
  // 只看未對應排班的打卡 `unmatched`;補打卡新增頁的帶入值(日期、分店、類型、對應排班);檢視 / 編輯頁沒有
  "schedule.attendance": ["tab", "month", "person", "org", "date", "unmatched"],
  "schedule.attendance.create-page": ["date", "org", "type", "entry"],
  "schedule.attendance.edit-page": [],
  "schedule.attendance.view-page": [],
  // 帳戶管理:分頁、即時現金帳的篩選(分店、日期、類型、收銀點)、58mm 流水單據 QR 帶的那一筆;
  // 銀未兌的狀態篩選 `prizes`、打開詳情的那一筆 `prize`、店面兌獎 [登記銀未兌] 帶入的值 `register`;
  // 銀行帳戶詳情、客戶代墊款帳戶詳情:交易清單的篩選(期間、類型)
  accounts: ["tab", "cash", "movementId", "prizes", "prize", "register"],
  "accounts.view-page": ["transactions"],
  "accounts.customer-advance-page": ["transactions"],
  // 叫貨、採購單:頁內分頁 `tab`、叫貨單列表的篩選 `requisitions`;新增頁的篩選只在畫面上(不進網址)
  "purchasing.requisition": ["tab", "requisitions"],
  "purchasing.requisition.create-page": [],
  // 進貨單:列表的篩選 `purchases`;新增頁從採購清單帶入的叫貨單單號 `requisition` 與分店 `branch`;
  // 檢視頁看舊修訂 `revision`(表單引擎的詳情零件)
  "purchasing.purchase": ["purchases"],
  "purchasing.purchase.create-page": ["requisition", "branch"],
  "purchasing.purchase.view-page": ["revision"],
  // 調貨單:列表的篩選 `transfers`;新增頁從採購清單帶入的叫貨單單號 `requisition` 與收貨分店 `to`;
  // 檢視頁沒有網址狀態
  "purchasing.transfer": ["transfers"],
  "purchasing.transfer.create-page": ["requisition", "to"],
  "purchasing.transfer.view-page": [],
  // 批售單:列表的篩選 `wholesales`(狀態、出貨分店、批售客戶、收款方式、頁碼);新增 / 編輯 / 檢視頁沒有網址狀態
  "purchasing.wholesale": ["wholesales"],
  "purchasing.wholesale.create-page": [],
  "purchasing.wholesale.edit-page": [],
  "purchasing.wholesale.view-page": [],
  // 庫存管理:頁內分頁 `tab`、庫存分頁的篩選 `stock`(分店、遊戲、狀態、批購日、本號);
  // 本的詳情:查刮刮樂帶來的張號 `ticket`(打開時標亮)
  inventory: ["tab", "stock"],
  // 刮刮樂設定:選的分店 `org`(張數店規格第 4 節)
  "lottery-settings": ["org"],
  // 店面管理:頁內分頁 `tab`、看板 / 撤銷售出 / 現金更正 / 兌獎紀錄的分店 `org`、其他申請(表單引擎的預設列表)的篩選 `list`、
  // 兌獎紀錄的篩選與頁碼 `redemptions`(期間、收銀點、狀態、登記人、單號、頁碼);
  // 盤點紀錄的篩選與頁碼 `stocktakes`(類型、狀態、頁碼);班次結帳歷史紀錄的篩選與頁碼 `checkouts`(期間、收銀點、類型、狀態、頁碼);
  // 新增頁:撤銷售出申請帶入的分店 `org` 與張 `ticket`(看板 [送撤銷售出申請])、全店重刷帶入的位置 `place` 與原因 `reason`、
  // 依張數撤銷帶入的「遊戲 + 張數」列 `game` / `point` / `count`;臨時盤點的分店 `org` 與範圍 `scope`;
  // 交班結帳帶入的那一班 `shift`(看板 [交班結帳]);日結的類型 `type=daily`(看板 [日結]);
  // 盤點中登記 `session`(看板登記好帶進來);全店重刷頁的那一次 `rescan`(看板 [前往重刷] / 開始重刷)
  store: ["tab", "org", "list", "redemptions", "stocktakes", "checkouts"],
  "store.create-page": [
    "org",
    "ticket",
    "place",
    "reason",
    "game",
    "point",
    "count",
    "scope",
    "shift",
    "type",
    "session",
    "rescan",
  ],
  // 檢視頁:盤點確認申請沒有網址狀態,其他表單沿用表單引擎的預設檢視頁(對話框、看的修訂)
  "store.view-page": ["dialog", "revision"],
  "store.edit-page": [],
  "inventory.book-page": ["ticket"],
  // 期初建檔頁:選的分店 `org`(庫存管理頁首 [期初建檔] 帶過來)
  "inventory.opening-page": ["org"],
  // 沿用表單引擎預設頁、只套了根組織守門(`module-pages.ts` 的 `gateTenant`)的那幾頁:網址狀態同表單引擎預設
  // (`app/base/url-state-inventory.ts` 的 `formModuleUrlStateInventory`)
  "schedule.manage.view-page": ["dialog", "revision"],
  "schedule.manage.create-page": [],
  "schedule.manage.edit-page": [],
  "purchasing.requisition.view-page": ["dialog", "revision"],
  "purchasing.requisition.edit-page": [],
  "purchasing.purchase.edit-page": [],
  "purchasing.transfer.edit-page": [],
};
