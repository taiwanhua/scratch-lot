/**
 * `@repo/domain/project/lottery` 的出口檔(bunchee 由 `exports` 名反推本檔)。
 * 刮刮樂的張數核心(專案規格 6.3、7.1、7.2、7.6;正本 `docs/modules/project/inventory.md`「資料與帳本」):
 *
 * - `book-scan.ts`:刷到的碼對到哪些本(正面的碼對到好幾款遊戲同本號 → 請刷背面編號或選遊戲;點收與調貨新增頁共用)
 * - `ticket-code.ts`:編號解析(背面編號 / 正面編號 / 正面條碼)、本號補 0、本編號 / 張編號、張號區段
 * - `ticket-events.ts`:張的狀態、位置、鎖定與張數事件類型
 * - `book-stats.ts`:本的即時計算(待標註、剩餘、持有、未拆 / 檯面中 / 售完)與已給本數
 * - `count-mode.ts`:張數店的盤點制度、挑張順序、對號的配對張、補點編號到期、張數盤點的差異
 * - `count-report.ts`:張數店的營運報表(對號成本差怎麼分、要不要標估算、盤點制度與補點編號的註記、月底未補點編號)
 * - `counter-moves.ts`:收回、移櫃(刷條碼、依張數)、移櫃暫停、拆本的手上實際張數、報廢只限庫存
 * - `portable-lookups.ts`:可以跟著受管表單交付的 lookup 來源(種子組裝與 api 匯出共用)
 * - `purchase.ts`:進貨單的表單代號 / 欄位 key、明細列、批購金額、應付、點收刷條碼的比對與進度
 * - `transfer.ts`:調貨單的表單代號 / 欄位 key、權限、明細列、金額、張號區段、收付按鈕先填值與核准前檢查
 * - `requisition.ts`:叫貨單的表單代號 / 欄位 key、新遊戲、銷售欄、排序、預估批購金額、超過預計要給本數
 * - `inventory.ts`:庫存管理的模組 key、權限 key、分頁與更正跳號的規則
 * - `redemption.ts`:兌獎的狀態、上限、撤銷方式、抽屜應有 / 事後更正淨額、進貨單的兌獎合計
 * - `store.ts`:店面管理的模組 key、權限 key、分頁、看板頻道、剩很少的門檻與期初零用金的規則
 * - `store-sales.ts`:店面的刷到時怎麼處理、當下撤銷的條件、拆本精靈的檢查
 * - `store-forms.ts`:撤銷售出申請、現金更正單的表單代號 / 欄位 key、存值解析與送出前檢查
 * - `sale-reversal-plan.ts`:撤銷售出申請送出時鎖哪幾張(刷的張先對號、依遊戲 + 張數挑張)、核准後張回到哪裡
 * - `stocktake.ts`:盤點的類型 / 狀態、盤點內容(含張數盤點的組)、與盤點那一刻比對的差異、送出前的檢查、[上一本] [下一本]
 * - `renumber.ts`:補點編號(自動對號、核准後的制度、移櫃暫停跟著登記走、月底補點編號的關帳檢查、日結第 ② 步的預設)
 * - `rescan.ts`:全店重刷(一個位置的處理、位置狀態、自動取消、開始重刷的互斥、B5 擋盤點的組、重刷提醒)
 * - `stocktake-session.ts`:盤點中登記(同位置一次一人、1 小時自動失效、接續、全店盤點中不能交班)
 * - `checkout.ts`:交班結帳的表單代號 / 欄位 key、結帳內容、面額表、應有 / 實點 / 差額與交接的檢查
 * - `daily-close.ts`:日結的結帳內容、精靈步驟、小金庫應有的各項、存入銀行的檢查、涵蓋計算期間沒有日結的日子
 * - `expiry.ts`:到期狀態(證照到期、遊戲停售日共用:30 天內 = 即將到期、已過;租戶時區日曆天)與色調
 * - `sale-eligibility.ts`:合格銷售(合格 / 不合格 / 不確定)與色調
 * - `stocked-at.ts`:入庫時間(最早一次進貨點收、調貨點收、期初建檔進到這家店)
 * - `dealer-limits.ts`:經銷商與關係人文字欄位的長度上限(api 檢查與 admin 欄位下的格式要求共用)
 * - `farm-association.ts`:農會文字欄位的長度上限
 * - `wholesale-customer.ts`:批售客戶文字欄位的長度上限、下拉文字「店名 · 電話」
 * - `wholesale.ts`:批售單的表單代號 / 欄位 key、權限、收款方式、明細列、批售金額、核准前「已收 = 批售金額」的檢查
 */
export * from "./book-scan";
export * from "./book-stats";
export * from "./checkout";
export * from "./count-mode";
export * from "./count-report";
export * from "./counter-moves";
export * from "./daily-close";
export * from "./dealer-limits";
export * from "./expiry";
export * from "./farm-association";
export * from "./inventory";
export * from "./opening";
export * from "./portable-lookups";
export * from "./purchase";
export * from "./receipt-links";
export * from "./redemption";
export * from "./requisition";
export * from "./sale-eligibility";
export * from "./sale-reversal-plan";
export * from "./renumber";
export * from "./rescan";
export * from "./store";
export * from "./store-forms";
export * from "./stocktake";
export * from "./stocktake-session";
export * from "./stocked-at";
export * from "./store-sales";
export * from "./ticket-code";
export * from "./ticket-events";
export * from "./transfer";
export * from "./wholesale-customer";
export * from "./wholesale";
