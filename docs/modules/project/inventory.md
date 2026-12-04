# 庫存管理(技術)

## 用途

刮刮樂的本、張與張數事件(專案規格第 7 章):**庫存**(以本為單位的列表、查刮刮樂)、**本的詳情**(張數格子、事件時間軸、來源、成本;更正跳號、尋回、報廢、撤銷報廢)、**待查·遺失**、**預計要給本數**(分店 × 遊戲)。本、張、張數事件與預計要給本數四張表是進貨、調貨、店面、盤點、庫存管理共用的帳本(見「資料與帳本」)。

遊戲詳情(檔案管理)的「庫存概況」「預計要給本數」與乙類詳情(經銷商管理)的「預計要給本數」「在店庫存」分頁讀同一份資料、守同一個權限。

正本:`apps/db-migrator/seeds/project/inventory.ts`、`packages/domain/src/project/lottery/inventory.ts`

## 模組 key 與畫面

| key                      | 名稱     | sidebarType  | 路由                                | 說明                                                                                                                                                          |
| ------------------------ | -------- | ------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `inventory`              | 庫存管理 | link(列表頁) | `/inventory`                        | 分頁 庫存 \| 待查·遺失 \| 預計要給本數(Figma IN-01 91:17、IN-05 91:1109、IN-06 91:1375);右上 [查刮刮樂](IN-02)                                                |
| `inventory.book-page`    | 本的詳情 | hidden       | `/inventory/book-page/<id>?ticket=` | 頁首、來源 / 所在 / 成本、張數格子與選張操作列、事件時間軸(IN-03 125:1159 / 125:1699);更正跳號 / 尋回 / 報廢 / 撤銷報廢是彈窗(IN-04-3a、IN-04b / c、IN-04-2b) |
| `inventory.opening-page` | 期初建檔 | hidden       | `/inventory/opening-page?org=`      | 一家店導入時建檔已在店裡的本(期初建檔規格第 3 節;Figma OP-01–05)                                                                                              |

- 側欄順序 `order: 20`、圖示 `inventory`;沒有側欄數字。
- 分頁**不是模組節點**:綁了模組三個分頁都看得到(本模組沒有 `view`)。
- `?ticket=071`(查刮刮樂帶來的張號):打開本的詳情時把那一張選起來(標亮)。
- 查刮刮樂開著時宣告掃描用途 `inventory-lookup`(`useScanner`;條碼槍讀到的碼填進輸入框)。
- 共用元件(`apps/admin/src/components/project/lottery/`):`RecoverTicketDialog`(尋回;店面刷到待查或遺失的張也用它)、`AllocationsTable`(預計要給本數;三處共用)、`StockOverviewTable`(庫存概況 / 在店庫存)、`InventoryDetailTabs`(遊戲詳情、乙類詳情的四個分頁內容,登記在 `game-detail-tabs.ts` / `dealer-detail-tabs.ts`)、`ReasonFields`(原因下拉 + 說明)。

正本:`apps/db-migrator/seeds/project/inventory.ts`、`apps/admin/src/app/project/module-pages.ts`

## 權限表

規格 3.2 的 `inventory` **沒有 `view`**:讀取看模組有沒有綁(`InventoryAccess.assertModule`);遊戲詳情、乙類詳情的四個分頁在分頁登記加 `visible: hasInventoryModule`,沒綁庫存管理時不顯示。

| 權限 key                     | moduleId 指向 | 它是哪一頁的什麼                                                                                                                                                                                    |
| ---------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<每個節點>.*`               | 各節點        | wildcard;seed 自動產生                                                                                                                                                                              |
| `inventory.mark-skipped`     | `inventory`   | 本的詳情頁首 [更正跳號](`abilities.canCorrectSkips`)+ `swapLotterySkippedTicket`                                                                                                                    |
| `inventory.recover`          | `inventory`   | 本的詳情選張 [尋回]、[整本尋回]、待查·遺失分頁 [尋回]、店面刷到待查 / 遺失的提示 + `recoverLotteryTickets`                                                                                          |
| `inventory.scrap`            | `inventory`   | 本的詳情選未售的張 [報廢] + `scrapLotteryTickets`                                                                                                                                                   |
| `inventory.show-cost`        | `inventory`   | 本的詳情的成本卡(零散本兩批以上逐批列張號、張數、率、成本,再列合計與平均單張成本;批來自進貨點收紀錄,作廢的批不列)、待查·遺失的批購成本、報廢的損失(沒有時 api 回 null、畫面不顯示)                  |
| `inventory.edit-allocations` | `inventory`   | 預計要給本數點格子修改(庫存管理、遊戲詳情、乙類詳情三處;`canEdit`)+ `setLotteryAllocation`;沒有時唯讀                                                                                               |
| `inventory.opening`          | `inventory`   | 期初建檔頁(建檔、作廢)、本的詳情 [期初更正]、店面 / 盤點 / 重刷遇到期初已售時的 [期初更正] + `lotteryOpeningScan`、`createLotteryOpeningBook`、`voidLotteryOpeningBook`、`fixLotteryOpeningTickets` |

開通時建立的角色(規格 3.3,`apps/db-migrator/seeds/project/onboarding/role-grants/inventory.ts`):總部管理全部;店長 `mark-skipped`、`recover`、`scrap`、`show-cost`、`opening`(不含 `edit-allocations`);店員不給。期初建檔頁 `inventory.opening-page` 是 2026-11-24 才加的節點:既有租戶的租戶管理員副本由 migration `20261205120000_data_tenant-admin-new-modules.js` 補(已綁 `inventory` 才補,節點 + `inventory.opening-page.*`;專案 ADR-0001);開通時建立的角色由 migration `20261205130000_data_opening-page-role-grants.js` 照開通配方補(已綁 `inventory` 才補):總部管理 = 節點 + `inventory.opening-page.*`、店長 = 節點 + `inventory.opening`;店員不給。

## 頁面規則

### 庫存分頁(IN-01)

- 分店選擇器 `OrgTreeSelect scope="visible"`,預設目前組織,記在網址 `?stock=`;列出那個組織與它底下的分店**持有任何一張**的本(`holderOrgIds`)。
- 欄位:本編號(開頭 0 顯示 6 位)、遊戲、面額、所在分店(只算未售的張;拆開的本顯示「台北 70 / 新竹 30」;已批售的本寫買方「好運彩券行(已批售)」,看不到批售單寫原分店)、剩餘 / 總張數(讀本上的張數欄位)、待標註、停售日、已入庫天數、批購日、批購甲類、合格銷售(Figma IN-01-4 1067:22665);篩選:遊戲、狀態(顯示狀態:未拆 / 檯面中 / 庫存中 / 在途 / 待查 / 遺失 / 已報廢 / 已批售 / 售完,加上批售中、有待標註;`INVENTORY_BOOK_FILTER_STATES`)、來源、合格銷售、停售日、批購日起迄、本號。狀態以本上的張數欄位在資料庫篩選(`book-state-filter.ts`,和 `bookDisplayStateOf` 同一套判斷),批售中看張的鎖(自己範圍內有張被批售單鎖住的本,`InventoryViewService.stateConditionsOf`),資料庫分頁(每頁 50 本,`page` 記在網址);已撤銷的本不列。
- 排序(2026-12 客戶回饋 M-6):遊戲依停售日排名次(同一停售日同一名次 = dense rank,沒有停售日排最後)→ 批購日新到舊(沒有批購日排後)→ 本編號。不加欄位、不做 migration:先讀範圍內遊戲的停售日算名次(`gameRanksOf`),aggregate 以 `$indexOfArray` 對應名次後 `$sort` + 分頁(`pageOfBooks`)。
- 停售日(L1、L4):api 每本回 `discontinuedAt`、`discontinuedState`(`ok` / `expiring` / `expired`)、`daysToDiscontinued`,只有販售中的遊戲會標;30 天內(含當天)= 即將、過了 = 已過,以租戶時區日曆日算(`@repo/domain` `expiry.ts`,與經銷商證照到期共用 `EXPIRY_STATE_TONES`)。篩選 `discontinued: expiring | expired` 先找出符合的遊戲再以 `gameId $in` 篩本。
- 已入庫天數(D1–D3、M-5):逐家持有分店(`holdings[].stockedAt / stockedDays`)= 這家店**最早一次**入庫事件到今天的租戶時區日數;只算 `purchase`、`transfer_in`、`opening`(`STOCK_ENTRY_EVENT_TYPES`),`transfer_in` 只算「事件分店 = 調貨單收貨店」(作廢退回出貨店也寫調入但不算;收貨店以租戶邊界讀調貨單單頭,`InventoryNames.transferReceivers`)。售完 / 已批售沒有持有分店 → 畫面「—」。
- 合格銷售(E1–E4):逐家持有分店(`holdings[].saleEligibility`)= 分店對應乙類(`org_lottery_dealer`)的共同銷售人(`lottery_dealer_lottery_dealer` 的甲類)含這本的批購甲類 → `qualified`,不含 → `unqualified`;沒有批購甲類(期初建檔沒填)或分店沒有對應乙類 → `unknown`。關聯以租戶邊界**只讀 id**(`dealers/sale-eligibility.ts` `coSellersOfStores`,登記「反查」):甲類預設不共用、店長看不到甲類照樣判斷;不看經銷商狀態;依現在的關係算。篩選 `saleEligibility`:選單一分店依那家店、選上層組織時任一持有分店符合就列(E3),條件寫在 `holderOrgIds` + `purchaseDealerId` 上並要求本上有未售的張(`saleEligibilityConditionsOf`)。**近似**:一本拆在兩家店、其中一家只剩已售的張時,`holderOrgIds` 仍含那家店,篩選可能多列這本(列表上逐店標籤仍正確)。
- 期初建檔的本:有填批購甲類 / 批購日就照常顯示,沒填寫「導入前既有」。
- 張數店(張數店規格 13.2,Figma CS-22):本上有系統預設帶入的張(api `unmatchedCount`:已售·未對號、待查·未對號 + 遺失·未對號,遺失那格本上沒存、和未售的張同一次讀)→ 逐本剩餘是估算,寫「約 7 / 100」,欄名改「剩餘 / 總張數(約)」;遊戲合計(庫存概況)精確不標。

### 本的詳情(IN-03)

- 頁首標籤 = 顯示狀態(`bookStates.*`;進貨單作廢的本寫「已撤銷」);有張被批售單鎖住時寫「批售中」(看張的 `lockRefType`,不是本的顯示狀態)。已批售綠、批售中橘。
- 張數店(張數店規格 13.2,Figma CS-20):這本有系統預設帶入的張(`book.unmatchedCount` > 0)→ 副標題後加「· 剩 N 張(估算,含未對號 X 張)」;N = `remainingCount`(未售,庫存、檯面、在途都算,扣還沒標的跳號),X = 已售·未對號 + 待查·遺失·未對號,不算在 N 裡。編號店不寫。
- 格子狀態:未售 / 已售 / 調貨中 / 跳號 / 報廢 / 待查·遺失 / 其他分店 / 已選;被調貨單鎖住的未售是「調貨中」(`transferring`,圖例在有這種張時才打開)。「批售中」(`wholesaling`,被批售單鎖住的未售)「已批售」(`wholesaled`)同樣有才放圖例、都不能選;整本都是同一種時圖例只放那一種(Figma IN-03-4a / 4b)。能選:未售(報廢)、待查·遺失(尋回)、報廢(撤銷報廢);跳號不在格子選(更正跳號改在 [更正跳號] 視窗先刷實體,張數店規格 7.10)。系統預設帶入的張(張數店的未對號)畫虛線「已售·未對號」「待查·遺失·未對號」、不能選(只有張號確定的可以點選;[尋回]、[整本尋回] 只算確定的待查 / 遺失),圖例多這兩種,下方寫「虛線 = 系統預設帶入的張號」。
- **能不能操作某一張 = 張的所在分店在操作者的可見範圍內**(api 每張回 `operable`;底座可見範圍,不另寫總部特例):別店的張(例:調貨後留在出貨店的張)顯示「其他分店」(`TicketCell` 的 `otherStore` 變體)、不能選,圖例在有別店的張時才打開這一項。張分在不止一家店時,每格的提示寫所在分店。
- 選張後的操作列(`selectionActionsOf`):全部未售 → [報廢](只能報拆過的本在庫存的張:這本沒拆過(`abilities.bookOpened`)→ 停用並寫「這本還沒拆,請先拆本」;有張不在庫存 → 停用並寫「只能選在庫存的張;檯面上的張請先收回」,`scrapBlockOf`;Figma IN-03-2a / 2b);全部報廢 → [撤銷報廢];全部待查 / 遺失 → [尋回];混在一起只有 [取消選取];選到別店的張(`?ticket=` 帶來的)沒有按鈕。
- 這本沒有未售、而且有待查或遺失的張(例:賣 10 張、其餘 90 張待查)→ 頁首狀態列「這本待查中:日期 單號,責任分店 = …」+ [整本尋回](只算自己能操作的待查 / 遺失張;沒有就不顯示按鈕)。
- 所在卡、時間軸的收銀點名稱以租戶邊界查(`InventoryNames.cashPointNames`):別店的張在別店的收銀點也寫得出名稱。
- [標跳號](`abilities.canMarkSkips`;`markLotterySkippedTickets`,使用者 10/27 定案 M1):還有待標註、有權限、有自己範圍內沒被鎖的未售張時出現;點出 1 ~ 待標註張數的未售張,原因必填(「更正跳號原因」),帳本整批寫「跳號」事件(錯誤 `NO_PENDING_SKIPS` / `SKIP_COUNT_MISMATCH`)。
- [改成跳號](`abilities.canSkipNotPurchased`;`skipLotteryNotPurchasedTickets`,2026-12 客戶回饋 M-4,`inventory.mark-skipped`):零散本的「未進貨」張其實是這本沒有的號碼時用。有權限、有自己範圍內的未進貨張時,格子的未進貨也能選(只為了這個動作,`bookSelectableOf`);選到的全是未進貨 → 操作列出現 [改成跳號](`SkipNotPurchasedDialog`)。原因必填(「更正跳號原因」);帳本整批寫「改成跳號」事件(`not_purchased_skip`,未進貨 → 跳號,張記 `skippedUnpurchased`),同一個交易把本的迄號往後加同樣張數(`LotteryBooksService.extendBook`,補上的張是未進貨)。待標註張數不變(迄號 + N、跳號 + N);預計要給本數的「已給」不扣這種跳號;報表的待標註(`report-pending.ts`)不讀這種事件,算出來一樣。選到的不是未進貨 → `TICKET_STATUS_NOT_ALLOWED`。
- 頁首 [更正跳號](`abilities.canCorrectSkips`)要有權限、這本有跳號(記在哪家店都可以)、至少一張自己範圍內未售(或張數店系統預設帶入的狀態)、未鎖定、不在途的張;手機和 [標跳號] 收成一顆 [跳號 ▾] 選單(IN-03-3b)。
- 批售(規格 21.5,Figma IN-03-4a–4c、CS-20-2a–2c):來源卡的批售單(`sources[].wholesaleState`:`reviewing` 審核中 = 看張的鎖 / `shipped` 已出貨 / `voided` 有取消批售事件),角色綁了 `purchasing.wholesale.view-page` 而且看得到這張單時是連結;所在卡加「買方(已批售)」;時間軸的位置寫「中山店 庫存 → 買方」(取消批售相反)、單據寫「批售單 W-0001」「批售單 W-0001 作廢(原因)」。買方與作廢原因照讀者範圍讀批售單:買方 = 客戶的**店名**(單頭 `customer` 的 label 是「店名 · 電話」,以 id 經租戶內引用名稱讀 `storeName`;讀不到客戶才退回 label),作廢原因 = `voidReasonLabel`。張數店(`countStore`)批售中副標題加「· 剩 N 張(批售中,不能賣)」。
- 事件時間軸:同一時間、類型、人、單據、原因、從 → 到的張合成一列(「#041–065」或「整本」);人 / 單據欄有單號顯示單號,否則顯示操作的人。「拆本」事件在本的第一次拆本時間之後的寫「上檯面」(api `reopen`)。對號(`match`)的張欄寫「#041 ↔ #042」(api `matchPartner`:互換的另一張;在別本時帶本號「#041 ↔ 本號 056528 #042」,兩張都在這本只列一筆);撤銷報廢寫「撤銷報廢」。
- 跨班更正(規格的「銷售流水」就是張數事件;規格 6.12、10.4,使用者 10/08 定案):撤銷(當下撤銷、撤銷售出申請完成)和它撤銷的原售出不在同一班 → 類型後面標「(前期更正,屬於 X 班)」,X = 原售出那一班;盤點補登的事後更正(`postCloseOf`)→ 標它指向的那一班。讀取時從同一本的事件找原售出、以班次的 `label` 帶出(`correctionOfShift`),不另存欄位;格式與即時現金帳的流水相同。兌獎的事後更正不是張數事件,不在時間軸上。

### 更正跳號(IN-04-3a / 3b;規格 7.3,使用者 10/26 定案做法 D、11/02 定 先刷實體再點缺的那張,張數店規格 7.10)

- `SkipCorrectionDialog`(開著時宣告掃描用途 `inventory-skip-correction`):① 先刷或手輸實體在手上、系統記為跳號的那張(刷到的不是這一本、不是跳號 → 輸入框下方當下說明,[更正] 停用);② 再在格子點手上沒有的那張(未售;張數店另可選系統預設帶入的已售 / 待查 / 遺失·未對號,畫虛線);寫出結果、原因必填、勾選確認後 [更正],送 `swapLotterySkippedTicket` 帶 `scanned: true`。拿掉原本「格子先選一格跳號 + 一格未售」的做法。
- 張數店與轉換中(依要改標跳號那張的所在分店):沒給 `scanned: true` → `COUNT_STORE_SCAN_ONLY`;要改標跳號的那張是系統預設帶入的狀態 → 同一個交易先和同位置一張未售對號(`match`,配對照 6.2),這張變成未售再更正;同位置沒有未售 → `NO_MATCH_PARTNER`。

- 一次只更正一對:這本的一張跳號(記在哪家店都可以;跳號不算任何店的庫存)↔ 一張未售(自己範圍內、未鎖定、不在途,否則 `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED` / `TICKET_STATUS_NOT_ALLOWED`);兩張都帶版本(條件更新,版本不對 → `CONFLICT`)。
- 跳號那張 → 未售(「取消跳號」),**接手配對那張的所在分店、位置、單張成本**(規格 7.x 例外:更正跳號時,改回未售的張歸到做更正的那家店);所在分店不同時以帳本的跨店寫入換店(`crossStoreTenantId`,留一筆換店稽核 `data.reassign-org`)。未售那張 → 跳號(「跳號」)。一張換一張、成本中性;兩筆事件同一個時間、同一個交易,帳本順便重算本的 `skippedTicketNos`。
- 對話框寫出結果(「047 跳號 → 未售,放到 信義店 · 收銀點 A 檯面」「048 未售 → 跳號」)、原因必填(欄位管理「更正跳號原因」,「其他」要說明)、勾選「我已確認 047 的實體在我手上,048 實際不存在」才能 [更正](`SkipCorrectionDialog`)。原本「重選整份跳號清單」與「格子選一對 [對調跳號…]」的做法已拿掉。

### 尋回(IN-04b)

- 待查 / 遺失的張 → 未售、庫存、清掉責任分店;原因必填(「尋回原因」)。兩種入口,以有沒有給 `orgId` 區分:

| 入口                                                        | `orgId` | 回到哪裡                    | 範圍                                                                                               |
| ----------------------------------------------------------- | ------- | --------------------------- | -------------------------------------------------------------------------------------------------- |
| 從清單選(本的詳情、待查·遺失分頁、看板展開卡片;`keepStore`) | 不給    | **不換店**:張自己的所在分店 | 張的所在分店要在操作者的可見範圍內,否則 `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED`;帳本照操作者的範圍寫 |
| 刷到實體(店面刷到條碼;規格 7.4「刷到的那家店」)             | 給      | `orgId` 這家店              | 張可能在別的分店:經帳本的跨店寫入(只能移進操作者看得到的店)                                        |

- 刷到實體時,回到的要是操作者看得到的店(`store-orgs.ts` 的 `isVisibleStore`:沒有下層組織;與分店清單共用同一個認定),否則 `VALIDATION_FAILED` `RECOVER_TARGET_NOT_STORE`。畫面:呼叫端給了店(刷到的那家店)就用它;沒給時目前組織是店就回到它,不是店(最上層組織、區域)就選「回到哪家店」(`lotteryInventoryStores`)。從清單選時對話框寫「回到 X 庫存」(X = 這幾張的所在分店),不讓人選。
- 刷到實體時,回到的店還要是操作者**正在操作的店**(`recoverTargetOf`;否則 `FORBIDDEN` `RECOVER_TARGET_NOT_OPERATING_STORE`)。看板的分店是網址參數,api 沒有看板的狀態,所以只用 api 驗得到的依據:
  - 目前組織(`currentOrgId`,登入 / 切換組織時由 api 決定)是店 → 只能回到它;同時屬於兩家店的人要先切換組織。
  - 目前組織是上層組織(總部、區域;在看板操作某家店時目前組織不是那家店)→ 回到看得到的店,而且要有店面權限 `store.view`(進看板要的同一條)。畫面送看板正在看的那家店(`useStoreSaleFlow` 給 `store`)。
- 張換店只有調貨單與刷到實體的尋回;總部從本的詳情替中山店尋回 → 回到中山店;看板展開卡片在格子上點選也不換店。

### 報廢(IN-04c)

- 只能報**拆過的本在庫存**的未售、沒被鎖定的張(位置不變;張數店規格 7.8,兩種店一樣,`scrapBlockOf`:從沒拆過 `firstOpenedAt = null` → `book_unopened`、不在庫存 → `not_in_stock`,`SCRAP_NOT_ALLOWED` 帶 `scrapBlock` 與不合的張);原因必填(「報廢原因」)。張的所在分店要在操作者的可見範圍內,否則 `FORBIDDEN` `CROSS_STORE_NOT_ALLOWED`(反查整個租戶再擋,才分得出別店的張與「已被處理」)。
- 報廢事件存當下的成本快照 `cost`(= 那張的單張成本);**報表的報廢損失加總報廢事件的 `cost`**(四捨五入到元),`amount` 是 0。

### 撤銷報廢(IN-04-2b;張數店規格 7.8)

- 選報廢的格子 [撤銷報廢] → `undoLotteryScrap({ tickets, reasonKey, reasonNote? })`(`inventory.scrap`):原因必填(欄位管理「撤銷報廢原因」`lottery-scrap-undo-reason`,預設「報錯張」);寫 `scrap_undo`(狀態回未售、位置不變、記成本快照與原因);回 `lossCost` = 扣回的報廢損失(要 `inventory.show-cost`)。報廢的票不會退回彩券公司,沒有時限。只能撤銷報廢的張(`TICKET_STATUS_NOT_ALLOWED`);別店的張 `CROSS_STORE_NOT_ALLOWED`。報表在撤銷的期間扣回損失(T9)。

### 依遊戲統計(IN-07)

- 按鈕只在庫存分頁、[查刮刮樂] 右邊(D5;`InventoryPage` 讀網址 `?tab=`);統計庫存分頁選的分店(`useStockOrgId`,含下層)。
- `lotteryInventoryGameStats`:範圍內未售的張依本 × 分店 × 遊戲彙總,剩餘扣該分店的待標註(`pendingDeductionsOf`,同庫存概況),只算剩餘 > 0 的本;總張數算整本(`totalOfCounts`,D4);面額金額 = 剩餘 × 面額;批購成本 = 張的單張成本加總 × 剩餘比例(`show-cost`)。依遊戲代號排序,合計放上方摘要與表格最後一列;手機全螢幕。

### 預計要給本數(IN-06)

- 列 = 操作者看得到的**分店**(看得到的店 `isVisibleStore`,加上有庫存或預計要給本數的組織);欄 = 販售中的遊戲 + 有資料的遊戲。每格「已給 / 預計」;已給 = 整本 N 本 + 零碎「+N 張」;已給超過預計用警告色(只警告)。
- 遊戲詳情 = 一個遊戲、每家分店一列;乙類詳情 = 對應分店、每個遊戲一列(沒有對應分店時只顯示說明)。
- 修改寫 audit_log `lottery-allocation.edit`。

### 待查·遺失(IN-05)

- 列出操作者看得到的分店裡有待查或遺失的張的本,一本 × 一種狀態一列:本、遊戲、狀態、責任分店、張數、張號(區段)、來源(最近一筆待查 / 遺失事件的單號)、日期、天數(api `days`:租戶時區的日曆天差,沿用經銷商 `dealer-dates.ts` `daysSince`)、批購成本、[尋回]。張數 / 成本扣掉待標註(一本只扣一次,先扣待查那一列)。「確認遺失」在盤點確認申請(店面管理)。
- 張數店系統預設帶入的待查 / 遺失(未對號;張數店規格 7.9、13.2,Figma CS-21):不照本分,依「遊戲 × 責任分店 × 來源盤點」一列(來源盤點 = 這張最近一筆「待查」事件的盤點單;同一列狀態一樣,確認遺失後保留記號、改列在遺失):本寫「—」、張號寫「系統預設帶入」、來源寫「10/16 交班盤點」(盤點的日期與類型,api `sourceStocktakeType`)、不給 [尋回];點一下展開「本號 056527 · #090(系統預設帶入)· 這是系統預設帶入的張號,找到實體請刷條碼尋回,或做全店重刷。」(api `unmatchedBooks`;再點收起,`Table` 的 `renderExpanded`)。從清單尋回會把帶入的張號記回庫存,找到的可能是別張,所以不給。
- 期初建檔的本(期初建檔規格 5.3;api `bookSource` = `opening`,舊資料沒有 `source` 欄位回 `purchase`,未對號的列 null):表格「本」那格本號旁、手機卡片狀態標籤前加灰色「期初建檔」標籤;「來源」「天數」仍是讓這幾張變待查 / 遺失的單據(多半是盤點)與天數,不改寫(使用者 11/26 定:那兩欄的意思是「為什麼待查、待查多久」,寫「期初建檔 / —」會蓋掉真正的來源)。
- 手機(< sm)一列一張卡片(`InvestigationCards`,Figma CS-21 手機 862:22606;編號店 IN-05 沒有手機稿,確定的列沿用同一張卡片):確定的列「本號 · 遊戲 · 張數」+ 狀態標籤、「分店 · 張號 · 來源 · 日期 · 天數」、批購成本、[尋回],點卡片進本的詳情;未對號的列「遊戲 · N 張 · 系統預設帶入」,下方直接寫本號與張號和「找到實體請刷條碼尋回,或做全店重刷」,不給 [尋回]、不能點。電腦 / 平板照舊是表格。
- 來源單號:事件的 `refId` 是表單提交(進貨單、調貨單)時直接取單號;盤點寫的事件(待查、遺失、尋回)`refId` 是盤點單紀錄,單號取它帶的申請(盤點確認申請 / 結帳確認申請;`InventoryNames.serialNos`)。

### 庫存概況 / 在店庫存

- 分店 × 遊戲:未拆(本;這本從沒拆過、在這家店的張全部未售且在庫存)、庫存(拆過,張;其他在庫存的未售張:拆過後收回、尋回、調回;待標註算在未售時只在一家店扣一次)、檯面(張;未售且在檯面)、已售(張)。張照操作者的範圍讀。
- **待標註扣在哪家店**(規格 7.1):和本的詳情「所在分店」同一個共用函式 `holdingsWithoutPendingSkips`(各分店的未售張數**含在途**,跨店、以租戶邊界一次彙總;只篩一家店時也照整本判斷);扣的那家店**先扣庫存、不夠再扣檯面**(`inventory-stock.service.ts` 的 `pendingDeductionsOf`)。報表的期初 / 期末也用同一個函式(`report-pending-store.ts`)。

- **欄位錯誤**(REACT-18):查刮刮樂的編號格式不對寫在輸入欄下;尋回的原因、回到哪家店沒選或被擋下(`RECOVER_TARGET_NOT_STORE`)寫在那一欄下,Snackbar 只放通用句(`RecoverTicketDialog/inventory-field-errors.ts`);原因欄的預設句在 `ReasonFields`。

### 期初建檔(期初建檔規格;正本 Claude Doc「期初建檔規格」)

分店導入時把已在店裡的本建進系統:導入前已賣出的張記成期初已售(是「已售」的一種,售出來源 `opening`),不算銷售、現金與毛利。

- 每店一筆 `lottery_store_openings`(`orgId` 唯一、`closedAt`、`closedBy`、`history[]` 結束 / 重新開放、`version`):建檔、作廢、改成期初已售在同一個交易讀這一筆並 `$inc version`,和「結束」一定有先後;結束後一律 `STORE_OPENING_CLOSED`。沒有這一筆 = 進行中。
- 作廢:寫 `opening_void`、本改 `revoked`,本與張軟刪除(釋出本號可重建);報表的待標註與作廢時間讀已刪除的本(`report-pending.ts` 的 `includeDeleted`)。
- 期初更正:改回未售(放到選的收銀點檯面或庫存;結束後也可以)/ 改成期初已售(只在進行中);寫 `opening_fix`,原因類別「期初更正原因」`lottery-opening-correction-reason`。
- 其他模組遇到期初已售:店面刷到 → `OPENING_SOLD`(「導入前已賣出,請用期初更正」);撤銷售出申請 → `OPENING_SALE_NOT_REVERSIBLE`;盤點差異多一個動作 `opening_fix`;重刷結果 `opening_sold_here`。對號、依張數賣、依張數移櫃只挑未售或已售·未對號,不會挑到期初已售(OP12 測過)。
- 預計要給本數:`opening` 算進給的事件,期初建檔的本算 1 本;作廢的本是已撤銷,不算。
- 批購甲類 / 批購日(2026-12 客戶回饋;期初建檔規格 5.3):第 ③ 步選填,建檔時一起寫在本上(`purchaseDealerId`、`purchasedAt`)。甲類要是操作者看得到的甲類(`lotteryOpeningDealerOptions`:操作者範圍內的甲類,全部狀態,依證號排序;顯示「姓名 #證號」),批購日不能晚於今天。期初的批購日也進庫存分頁的批購日篩選(E5);沒填 = 合格銷售不確定。不更新甲類的「最近一次批購日」、不列入甲類的批購紀錄。
- [編輯批購資料](IN-04-6;`updateLotteryOpeningBookPurchase`,`inventory.opening`,只限期初建檔、未作廢的本、所在分店看得到):改 / 清空兩個欄位;甲類沿用原本的值時不檢查看不看得到(看不到的甲類照樣存),改成別位要看得到。畫面入口在本的詳情來源卡,條件沿用 `abilities.canFixOpening` + 本 `status = normal`。
- 稽核:`inventory.opening`(含批購甲類 / 批購日)、`inventory.opening-void`、`inventory.opening-fix`、`inventory.opening-close`、`inventory.opening-reopen`、`inventory.opening-purchase-edit`(改前 / 改後)。

正本:`apps/api/src/project/lottery/inventory/opening/`、`packages/domain/src/project/lottery/opening.ts`

## api 介面

### GraphQL

| 端點                                                                   | 權限                         | 說明                                                                                                                                                                               |
| ---------------------------------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lotteryInventoryBooks(input)`                                         | 綁了 `inventory`             | 庫存分頁;`orgId`(子樹)、`gameId`、`state`、`purchasedFrom` / `purchasedTo`、`bookNo`、`source`(`purchase` / `opening`;舊資料沒有來源 = 進貨)、`saleEligibility`、`discontinued`    |
| `lotteryInventoryGameStats(input)`                                     | 綁了 `inventory`             | 依遊戲統計(IN-07):`{ orgId? }`(子樹)→ 分店名稱、每款遊戲本數 / 剩餘(扣待標註)/ 總張數(整本,D4)/ 面額金額 / 批購成本(`show-cost`,沒有 = null)與合計                                 |
| `lotteryInventoryBook(id)`                                             | 綁了 `inventory`             | 本的詳情:本、全部的張(含版本、`operable`)、所在、事件時間軸、來源、成本(`show-cost`)、狀態列、`abilities`                                                                          |
| `lotteryTicketLookup(input)`                                           | 綁了 `inventory`             | 查刮刮樂:`{ gameCode?, bookNo, ticketNo }`;沒有遊戲代號時列出本號對到的每一款                                                                                                      |
| `lotteryInvestigations`                                                | 綁了 `inventory`             | 待查·遺失分頁;`canRecover`                                                                                                                                                         |
| `lotteryAllocations(input)`                                            | 綁了 `inventory`             | 預計要給本數:`{ orgId?, gameId? }` → 分店、遊戲、格子、`canEdit`                                                                                                                   |
| `lotteryStockOverview(input)`                                          | 綁了 `inventory`             | 庫存概況 / 在店庫存:`{ orgId?, gameId? }`                                                                                                                                          |
| `lotteryInventoryStores`                                               | 登入即可                     | 看得到的店(尋回「回到哪家店」的選項)                                                                                                                                               |
| `lotteryFieldOptions(categoryKey)`                                     | 登入即可                     | 刮刮樂的原因類別下拉(只收 `LOTTERY_FIELD_CATEGORY_KEYS`)                                                                                                                           |
| `setLotteryAllocation(input)`                                          | `inventory.edit-allocations` | 修改一格(0 以上的整數、備註 200 字內)                                                                                                                                              |
| `swapLotterySkippedTicket(input)`                                      | `inventory.mark-skipped`     | `{ bookId, skipped: { ticketId, version }, unsold: { ticketId, version }, scanned?, reasonKey, reasonNote? }`(張數店要 `scanned: true`)                                            |
| `undoLotteryScrap(input)`                                              | `inventory.scrap`            | `{ tickets: [{ ticketId, version }], reasonKey, reasonNote? }` → `{ count, lossCost }`                                                                                             |
| `recoverLotteryTickets(input)`                                         | `inventory.recover`          | `{ tickets: [{ ticketId, version }], orgId?, reasonKey, reasonNote? }`;不給 `orgId` = 從清單選、不換店                                                                             |
| `scrapLotteryTickets(input)`                                           | `inventory.scrap`            | `{ tickets: [{ ticketId, version }], reasonKey, reasonNote? }` → `lossCost`(`show-cost`)                                                                                           |
| `lotteryStoreOpening(orgId)`                                           | 綁了 `inventory`             | 一家店的期初建檔狀態:進行中 / 已結束、結束人與時間、歷程、已建檔的本(期初已售 / 在手上張數、位置、建檔人、能不能作廢)、`canOpen` / `canClose`                                      |
| `lotteryOpeningScan(input)`                                            | `inventory.opening`          | 期初建檔刷條碼 / 手輸:解析本號與張號,回遊戲、迄號預設、這本是否已在系統或在進貨單上                                                                                                |
| `createLotteryOpeningBook(input)`                                      | `inventory.opening`          | `{ orgId, gameId, bookNo, lastTicketNo, rate, soldTicketNos, skippedTicketNos, placements: [{ cashPointId?, ticketNos }], purchaseDealerId?, purchasedAt? }` → `{ bookId, count }` |
| `lotteryOpeningDealerOptions`                                          | `inventory.opening`          | 期初建檔 / 編輯批購資料的甲類選項(操作者看得到的甲類)                                                                                                                              |
| `updateLotteryOpeningBookPurchase(input)`                              | `inventory.opening`          | `{ bookId, purchaseDealerId?, purchasedAt? }`(null = 清空);只限期初建檔的本,留稽核                                                                                                 |
| `voidLotteryOpeningBook(bookId)`                                       | `inventory.opening`          | 作廢一本:只限這本還沒有其他動作(全部的張 `version` 1、都在原店)                                                                                                                    |
| `fixLotteryOpeningTickets(input)`                                      | `inventory.opening`          | 期初更正 `{ tickets: [{ ticketId, version }], to: unsold \| opening_sold, cashPointId?, reasonKey, reasonNote? }`                                                                  |
| `closeLotteryStoreOpening(orgId)` / `reopenLotteryStoreOpening(input)` | `lottery-settings.edit-org`  | 結束 / 重新開放(重新開放原因必填)                                                                                                                                                  |

- 讀取範圍:**本**照操作者自己的範圍(所在分店或持有任何一張的分店,資料共用 `holderOrgIds`);讀得到本,就以租戶邊界上下文讀它全部的張與事件(反查,`inventory-view.service.ts`)。每張的 `operable` = 張的所在分店在操作者的可見範圍內(`isOrgVisible`);報廢、撤銷報廢、尋回(從清單選)、更正跳號的未售那張用同一個判斷擋下別店的張(跳號那張記在哪家店都可以)。
- 組織、使用者、收銀點名稱以租戶邊界讀(`inventory-names.ts`);經銷商、單號照操作者的範圍讀;看不到的經銷商(甲類沒有共用給讀者的分店)在庫存列表與本的詳情顯示「(看不到)」,看不到的單號不顯示。
- 原因檢查:底座 `FieldOptionsService.assertReason`(`apps/api/src/fields/field-options.service.ts`;類別白名單 `LOTTERY_FIELD_CATEGORIES`,`apps/api/src/project/lottery/field-options/lottery-field-options.ts`;要是該類別啟用中的選項,「其他」說明必填)。下拉 `lotteryFieldOptions` 用同一支的 `optionsOf`。

正本:`apps/api/src/project/lottery/inventory/`、`packages/graphql/src/documents/project/lottery/inventory.graphql`

## 資料與帳本

四張模組資料表(`moduleKey = inventory`),登記在 `apps/api/src/project/database/lottery-inventory/registration.ts`。

### 所在分店與可見範圍

四張表的 `orgId` 都是**分店**:本 = 所在分店、張 = 目前所在分店、張數事件 = 事件後這張所在的分店、預計要給本數 = 分店。

- 換店(調入、尋回到刷到的那家店、整本調貨)只經帳本服務呼叫底座的批次搬家入口 `reassignOrgMany`(一般更新不准改 `orgId`;同一批搬到同一家店的張寫**一筆**稽核 `data.reassign-org`,`after.ids` 列出搬了哪幾張、`after.count` 張數)。
- 讀取放行(規格 7.1:分店持有某本任何一張,就能讀那一本):本宣告資料共用 `sharedByFields: holderOrgIds`。帳本在張換分店、或跳號進出時重算 `holderOrgIds`;所有可用(非跳號)的張都在同一家店時,本搬到那家店(整本調貨)。
- 張、事件、預計要給本數照可見範圍(`private`):分店的人只看得到自己店的張;中間層(區域)與最上層組織的人照可見性開關看得到底下的分店。
- 四張表**不能是資料範圍目標**:帳本、本的張數與狀態計算、預計要給本數、遊戲引用檢查會用租戶邊界上下文讀寫,那個上下文沒有角色,規則會把它收窄(`apps/db-migrator/seeds/project/inventory-data-scope.test.ts` 鎖住)。

### 本 `lottery_books`

| 欄位                                                      | 規則                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gameId`、`gameCode`                                      | 遊戲與代號快照                                                                                                                                                                                                                                                                                                                                       |
| `bookNo`                                                  | `^\d{7}$`;輸入 6 位自動補 0;開頭 0 時顯示 6 位                                                                                                                                                                                                                                                                                                       |
| `bookKey`                                                 | `5164-0056527`,租戶內唯一(部分唯一索引,只算未刪除的);顯示 `5164-056527`                                                                                                                                                                                                                                                                              |
| `printVersion`                                            | 預設 "1"                                                                                                                                                                                                                                                                                                                                             |
| `purchaseSubmissionId`、`purchasedAt`、`purchaseDealerId` | 進貨快照                                                                                                                                                                                                                                                                                                                                             |
| `rate`、`cost`                                            | 批購金額率(整數 %)、成本(元);小數四捨五入                                                                                                                                                                                                                                                                                                            |
| `standardTickets`                                         | 遊戲整本張數的快照;待標註張數 = 迄號 − 標準張數 − 已標跳號 − 未進貨張數(不小於 0;零散本實際不存在的號碼永遠是未進貨,不會變成待標註)                                                                                                                                                                                                                  |
| `firstTicketNo`、`lastTicketNo`                           | 起號一律 "001";迄號 ≥ 標準張數且 ≤ 999                                                                                                                                                                                                                                                                                                               |
| `skippedTicketNos`                                        | 跳號(拆本時標註,數量 = 待標註張數)                                                                                                                                                                                                                                                                                                                   |
| `lockedTicketCount`                                       | 被單據鎖定的張數(lookup 篩「未被鎖定」= 0)                                                                                                                                                                                                                                                                                                           |
| `ticketCounts`                                            | 各狀態張數 `{ stock, counter, inTransit, sold, scrapped, investigating, lost, wholesaled, unmatchedSold, unmatchedInvestigating, notPurchased }`(跳號不算;`unmatchedSold` / `unmatchedInvestigating` 是張數店的已售·未對號、待查·未對號,已算在 `sold` / `investigating` 內;`notPurchased` = 未進貨,不算總張數與剩餘,> 0 = 零散本(`isScatteredBook`)) |
| `firstOpenedAt`                                           | 第一次拆本時間;null = 從沒拆過                                                                                                                                                                                                                                                                                                                       |
| `status`                                                  | `normal` / `revoked`(進貨單作廢、期初建檔作廢)                                                                                                                                                                                                                                                                                                       |
| `source`、`openedBy`、`openingAt`                         | 來源 `purchase`(預設、舊資料)/ `opening` 期初建檔;期初建檔的建檔人與時間(進貨的本 = null)。期初建檔的本批購日、批購甲類選填(沒填畫面顯示「導入前既有」),可用 [編輯批購資料] 改                                                                                                                                                                       |

**張數由帳本服務維護,狀態由張數算出**(使用者 10/27 定案 B;規則在 `@repo/domain/project/lottery` 的 `book-stats.ts`,api `LotteryBooksService.statsOf`):`ticketCounts` 建本時 = 全部在庫存,之後只經帳本 `$inc`(見「帳本」);`firstOpenedAt` 在帳本寫第一筆「拆本」事件時填。顯示狀態 `bookDisplayStateOf`(已撤銷 / 未拆 / 檯面中 / 庫存中 / 在途 / 待查 / 遺失 / 已報廢 / 已批售 / 售完,依序判斷);「未拆」= 從沒拆過(`isBookSealed`;一家店的未拆 `isUnopenedInStore`),拆過一次就永遠不算未拆。零散本(有未進貨的張)從沒拆過也算未拆(可以拆本上檯面),但不是「整本原封不動」(`isBookWholeSealed` = 未拆而且沒有未進貨):整本批售、整本調貨要這一層。讀取時算:待標註張數、剩餘張數(`remainingOfCounts`:未售 − 待標註;還沒標的跳號實體不存在)、總張數(`totalOfCounts`:紀錄張數 − 待標註;紀錄張數只加不重疊的格,已售·未對號、待查·未對號已含在已售、待查內,不再加一次)。待標註一本只扣一次,扣在還沒確認實體的那一組(`pendingPlacementOf`:有待查 / 遺失 → 那一組,剩餘不扣;沒有 → 未售,剩餘扣、所在分店只扣張數多的那家 `holdingsWithoutPendingSkips`;使用者 10/27 定案)、各分店的未售張數(`holdingsOf`,讀這本未售的張)。**待標註的跳號不算張數**(使用者 10/27 定案甲;`withoutPendingSkips`):帳本分不出是哪幾張,`ticketCounts` 存紀錄張數;總張數與持有張數在「整本一起(張數 = 標準張數 + 待標註)」時扣掉待標註,例:迄號 101、標準 100、未拆 → 總張數 / 持有 100;待查·遺失分頁的一列同樣扣(`ticketCount`、成本 = 單張成本合計 × 張數比例),張的清單照列 101 張紀錄。報表、調貨、盤點的口徑見各自文件。

### 張 `lottery_tickets`

| 欄位                             | 規則                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bookId`、`gameId`、`bookNo`     | 本與快照                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ticketNo`                       | 3 碼字串                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `ticketKey`                      | `5164-0056527-001`,租戶內唯一                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `status`                         | `unsold` / `sold` / `skipped` / `scrapped` / `investigating`(待查)/ `lost` / `wholesaled`(已批售:終點狀態,只有作廢批售單能改回未售)/ `not_purchased`(未進貨:零散本還沒零散進貨的張,建本時建、不寫事件;零散進貨點收改未售、作廢那張進貨單改回未進貨、本的詳情可改成跳號);跳號 = 實體不存在,不算庫存、成本與損失;跳號與未進貨合稱「實體不在本租戶」(`isAbsentTicketStatus`),不算持有分店、總張數、剩餘、成本、報表、盤點;店面銷售、收回 / 移櫃、全店重刷、撤銷售出申請刷到未進貨的張一律當「不是本店的張」(`isHeldInStore`) |
| `location`                       | `{ kind: stock \| counter \| in_transit, cashPointId }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `lockedBy`                       | `{ refType: transfer \| sale_reversal \| wholesale, refId }` 或 null;被調貨單鎖定 = 「調貨中」、被批售單鎖定 = 「批售中」(兩者 `isDocumentLock`);鎖定時不能賣                                                                                                                                                                                                                                                                                                                                                             |
| `responsibleOrgId`               | 待查或遺失時的責任分店                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `unitCost`                       | 點收時 = 本的成本 ÷ 標準張數(零散進貨 = 那一批的金額 ÷ 張數),**不四捨五入**(存除出來的值,一本加總 = 這本的成本;報表加總單張成本後再四捨五入到元);調入時由調貨改                                                                                                                                                                                                                                                                                                                                                           |
| `soldAt`、`soldBy`、`soldSource` | 最近一次售出(`scan` / `manual` / `stocktake` / `count` 依張數)                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `unmatched`                      | 未對號(張數店):張號是系統照挑張順序預設帶入的;改成未售或報廢時帳本自動清掉                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `saleEventId`                    | 這張現在帶著的售出事件 id:售出時帳本寫入(整批售出以 `bulkUpdateByIds` 一次寫)、撤銷時清成 null;對號時跟著售出資訊換到另一張,撤銷一律找帶著這筆售出的張                                                                                                                                                                                                                                                                                                                                                                    |
| `version`                        | 樂觀鎖,每次變動 +1;鎖定 / 解除也用掉一個版本(不寫事件)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

索引:`(bookId, ticketNo)` 唯一、`(orgId, bookNo, ticketNo)`、`(orgId, location.kind, status)`、`(tenantId, ticketKey)` 唯一。

### 張數事件 `lottery_ticket_events`(只新增)

欄位:`eventId`、`ticketId`、`bookId`、`gameId`、`orgId`、`at`、`by`、`type`、`from`、`to`(狀態、位置、收銀點、所在分店的快照)、`quantity`(一筆一張)、`amount`(**一律正數**)、`cost`(成本快照:沒指定就記事件前的單張成本,之後調貨改了單張成本也不變;報表的已售成本、期初 / 期末成本都用它)、`cashEffect`(`none` / `increase` / `decrease`)、`cashPointId`、`shiftId`、`refType`、`refId`、`reasonKey`、`reasonNote`。索引 `eventId` 唯一、`(orgId, at)`、`(cashPointId, at)`、`(ticketId, at)`、`(orgId, gameId, type)`。

事件類型(`packages/domain/src/project/lottery/ticket-events.ts`):`purchase` 進貨、`purchase_void` 進貨作廢、`open` 拆本、`recall` 收回、`move` 移櫃、`sale` 售出、`sale_stocktake` 售出(盤點補登)、`sale_undo` 撤銷、`skip` 跳號、`unskip` 取消跳號、`scrap` 報廢、`transfer_out` 調出、`in_transit` 在途、`transfer_in` 調入、`investigate` 待查、`lose` 遺失、`recover` 尋回、`cost_adjust` 成本調整(調貨改單張成本時寫)、`match` 對號(張數店,兩張互換狀態 + 位置,`refType: ticket_match`)、`renumber_confirm` 張號確認(補點編號核准、全店重刷全部刷完時清未對號記號)、`scrap_undo` 撤銷報廢、`opening` 期初建檔(每張一筆,含期初已售與跳號;`refType: opening`、`refId` = 本)、`opening_fix` 期初更正、`opening_void` 期初建檔作廢、`not_purchased_skip` 改成跳號(零散本的未進貨 → 跳號,M-4)。事件的 `from` / `to` 快照多記 `unmatched`。

### 帳本服務(唯一入口)

張的目前狀態與事件**只經** `apps/api/src/project/lottery/tickets/ticket-ledger.service.ts` 的 `TicketLedgerService` 寫入,在呼叫端給的同一個交易裡(呼叫端先 `TransactionService.withTransaction`,把 session 傳進來)。第二個參數 `LedgerContext` 決定讀寫範圍:

| `LedgerContext`                                         | 範圍                                                                                                                                                                                            | 用在                                                                                                                   |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `{ operator }`                                          | 操作者自己的範圍(張要在他的可見範圍內)                                                                                                                                                          | 一般情況:售出、拆本、移櫃、調出、盤點、報廢……                                                                          |
| `{ operator, crossStoreTenantId }`                      | 這個租戶的租戶邊界上下文(例外寫入,仍記得是哪位操作者);**只能把張移進操作者看得到的店**:每一筆都要帶 `patch.orgId`、目標在他的可見範圍內,否則整批 `FORBIDDEN`(`reason: CROSS_STORE_NOT_ALLOWED`) | 張還在別的分店、由這家店的人寫:調入、尋回到刷到的那家店                                                                |
| `{ operator: null, crossStoreTenantId }`                | 租戶系統身分                                                                                                                                                                                    | 沒有操作者的系統寫入;不能換店(搬家要寫稽核)                                                                            |
| `{ operator: null, crossStoreTenantId, systemActorId }` | 租戶系統身分,代表觸發它的人                                                                                                                                                                     | 事後動作的系統寫入要換店(作廢調貨單把張搬回出貨店):目標可以是租戶內任何一家店,搬家稽核與事件的「誰」記 `systemActorId` |

| 方法                                                                                     | 做什麼                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `applyTicketEvents(session, ledger, events)`                                             | 每筆以「`version` = `expectedVersion`(+ `expectedStatuses`)且沒被鎖定(或是 `allowLockedBy` 的同一個鎖)」條件更新,`version` +1,同時新增一筆事件;`patch.orgId` 換店時再走 `reassignOrgMany`(同一個交易)。不符 → `CONFLICT`(「已被處理」),整個交易回復。事件 id = `<ticketId>:<expectedVersion + 1>`:同 id 已寫過且內容相同 → 重送,回 `applied: false`、不重複寫入;內容不同 → `CONFLICT` |
| `lockTickets(session, operator, ticketIds, lock)`                                        | 設定 `lockedBy`(已是同一個鎖 → 不動;被別的鎖住 → `CONFLICT`),本的 `lockedTicketCount` 跟著加;回每張的新版本 `{ ticketId, version, changed }`;只照操作者自己的範圍(不接受跨店)                                                                                                                                                                                                         |
| `unlockTickets(session, operator, ticketIds, lock)`                                      | 解除自己的鎖(已沒有鎖 → 不動;別的鎖 → `CONFLICT`);回每張的新版本;只照操作者自己的範圍                                                                                                                                                                                                                                                                                                 |
| `lockTicketsInTenant(session, tenantId, ticketIds, lock)` / `unlockTicketsInTenant(...)` | 同 `lockTickets` / `unlockTickets`,以這個租戶的租戶邊界上下文改(事後動作的系統身分只看得到單據的組織,張在別家店);只動這個鎖、不換店、不寫事件                                                                                                                                                                                                                                         |

- **跨店寫入的限制**:目前只有「移進來」的用途(調入、尋回),所以規則寫成「每筆都要換店、目標看得到」;跨店把別店的張賣掉、報廢、移走一律 `FORBIDDEN`。之後若出現不需要換店的跨店用途,改成依事件類型列白名單,寫在這裡。沒有操作者的系統寫入不受此限(也不能換店)。
- 「誰」(事件的 `by`、售出的 `soldBy`)一律是帳本的操作者;權限與業務規則(誰能賣、能不能撤銷)由呼叫端判斷。
- **鎖定 / 解除會用掉一個版本、不寫事件**:鎖定之後要寫事件,用鎖定回傳的版本當 `expectedVersion`。
- **同時重送時,後到的回 `CONFLICT`**:「重送不重複寫入」只在第一筆已提交之後成立;兩個相同的請求同時進來時,後到的那個在交易重跑後看到版本已變,回「已被處理」,呼叫端照「已被處理」處理(重讀後顯示已售出)。
- 金額不是正數 → `VALIDATION_FAILED`(`fields: ["amount"]`)。
- **整批寫**(TX-06):`applyTicketEvents` 一次讀這批的張與既有事件;條件(版本、狀態、鎖)與要改的欄位都相同的張一次 `updateMany`,寫入筆數不符 → `CONFLICT`(`ticketIds` = 沒寫到的張);換店依目標店一次 `reassignOrgMany`;事件一次 `createMany`;本的持有分店與跳號清單依租戶一次讀、結果相同的本一次寫;本上的張數(`ticketCounts`)依張從哪一格移到哪一格算出每本的增減,增減相同的本一次 `updateMany` `$inc`(每多一種增減多一次往返),第一筆「拆本」事件同一次寫 `firstOpenedAt`(只寫還沒有的本);整本搬到同一家店的本一次 `reassignOrgMany`(全有或全無,有一本搬不了 → `CONFLICT`、`bookIds` 列出那幾本,整筆回復,不靜默不搬)。每筆要改的值不同時(作廢調貨單把單張成本改回各本自己的)依值分組,每多一種值多一次往返。同一張在同一批出現多次(作廢調貨單的「調出」再「調入」)依輸入順序分輪套用,後一筆的 `expectedVersion` 是前一筆寫完的版本。鎖定 / 解除同樣一次讀、同版本一次寫、本的鎖定張數依增減量一次寫。資料庫往返數與張數、本數無關(作廢 4 本進貨單約 75 次;逐張時每本約 500 次,dev 上幾本就超過交易 60 秒上限),由進貨單 / 調貨單 / 盤點測試的指令數上限鎖住。
- 張換分店或跳號進出後重算本的持有分店與跳號清單(`skippedTicketNos`),要看整本的張,以這本所在租戶的租戶邊界上下文讀寫(仍記得操作者)。

### 批售

`WholesaleLedger`(`wholesale-ledger.service.ts`,專案規格 21.5)經帳本寫批售,呼叫端(批售單掛接點)給交易、租戶邊界的 `reader`、單據與「誰」:

| 方法                    | 做什麼                                                                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 鎖定 / 解除             | 沿用 `lockTicketsInTenant` / `unlockTicketsInTenant`,鎖 = `wholesaleLockOf(submissionId)`                                                                          |
| `ship(write, lines)`    | 這張單鎖住的張每張寫 `wholesale`(`amount` = 那一列批售金額 ÷ 張數,不四捨五入)、未售 → 已批售、解鎖;所在分店與位置不變;鎖住的本和明細對不上 → `CONFLICT`            |
| `cancel(write, reason)` | 這張單批售出去的張每張寫 `wholesale_void`(`amount` 同原批售事件,帶作廢原因)、已批售 → 未售庫存;單張成本與 `firstOpenedAt` 不變(仍是未拆);已不是已批售 → `CONFLICT` |

- 待標註的跳號照整本調貨:整本的張都寫(迄號 101 → 101 張已批售),總張數由 `totalOfCounts` 扣。
- 零散本(有未進貨的張)不是整本:`wholesaleBookProblemOf` 回 `scattered`(「是零散本,不能整本批售」);調貨單同理只能選張(整本 `isWhole` 與 `isLineValid` 都把零散本當「拆過」)。
- 鎖住張的單據單號一律經 `TicketLockDocuments.serialsOf`(調貨單、批售單都是表單提交,讀 `serialNo`;店面刷到、調貨選張共用)。
- 被批售單鎖住的張和調貨中一樣處理:拆本清單、盤點、調貨、報廢、配對張都以「沒有鎖」挑(`lockedBy: null`),不分鎖定來源;要分來源的地方用 `isDocumentLock`。

### 本的建立

`LotteryBooksService.createBook(session, operator, input)`(`books.service.ts`)**只給進貨點收用**,以點收人自己的範圍寫(點收分店要在他的可見範圍內,而且在他當前組織的租戶裡 —— 本編號以這個租戶判斷重複;不是 → `VALIDATION_FAILED`,`reason: STORE_OUTSIDE_TENANT`):本號補 0、本編號(租戶內重複 → `VALIDATION_FAILED`,`reason: BOOK_KEY_DUPLICATE`)、迄號不在「標準張數 ~ 999」→ `VALIDATION_FAILED`(`reason: LAST_TICKET_NO_OUT_OF_RANGE`);以 `createMany` 一次建立 001 到迄號的每一張(未售、庫存、`version` 1)與每張一筆「進貨」事件;回待標註張數(跳號在拆本時標註)。

期初建檔也用 `createBook`,多給 `opening` 計畫(`soldTicketNos`、`skippedTicketNos`、`placements`;呼叫端先以 `openingPlanProblemOf` 檢查):每張照計畫建成期初已售(`soldSource: opening`、`saleEventId: null`、不算銷售也不碰現金)/ 跳號 / 檯面或庫存的未售,事件寫 `opening`,本記 `source: opening`;拆過的本 `firstOpenedAt` = 建檔時間。

### 預計要給本數

`LotteryAllocationsService`(`allocations.service.ts`):

- `allocationStatus(operator, orgId, gameId)`:已給 = 進貨 + 調入 − 調出(累計,售出不扣;零散進貨作廢的「進貨作廢」事件(張改回未進貨)也扣;未進貨的張沒有進貨事件,不算;從未進貨改成的跳號(`skippedUnpurchased`)不扣);每本在這家店的淨張數(扣掉跳號)≥ 標準張數算 1 本,否則算「+N 張」,零碎張數不湊成一本(例:進 2 本、調出 30 張 → 1 本 +70 張)。以操作者當前組織所在租戶的租戶邊界上下文讀整個租戶的事件(出貨店也算得出收貨店;反查),別的租戶的分店 → `NOT_FOUND`;權限由呼叫端判斷。叫貨單、進貨單、調貨單「超過只警告」用它。
- `allocationStatuses(operator, orgId, gameIds)`:一家店 × 多個遊戲(叫貨單新增頁);同上的規則,回傳順序同 `gameIds`、沒有資料補 0 列;`allocationStatus` 取它的第一筆。三個方法與 `allocationMatrix` 共用同一份計算 `cellsOf`。
- `allocationMatrix(operator, orgIds, gameIds?)`:多家店 × 多個遊戲一次算(庫存管理的矩陣、遊戲詳情、乙類詳情);只回有設定預計或已給 > 0 的格子;操作者看不到的分店直接略過(防線)。需要算操作者看不到的分店時(例:調貨單由出貨店算收貨店的已給),不要經過 `allocationMatrix`,改走內部的 `cellsOf`(租戶邊界上下文;**權限與可見性由呼叫端負責**)。
- `setAllocation(operator, { orgId, gameId, plannedBooks, note })`:新增或修改(唯一 `(orgId, gameId)`),寫 audit_log `lottery-allocation.edit`;以操作者的範圍寫。

### lookup 來源 `lottery_book`

調貨單選本用(B2d 連動篩選):欄位 `bookKey`、`gameCode`、`bookNo`、`lastTicketNo`;可篩 `gameId`、`orgId`(所在分店)、`holderOrgIds`(在某店)、`lockedTicketCount`(未被鎖定 = 0)、`status`;顯示欄 `bookKey`。範圍照可見範圍 + 資料共用。正本 `apps/api/src/project/lookup-providers.ts`。

### 遊戲引用檢查

`BookGameUsage`(`book-game-usage.ts`)向檔案管理登記 `lottery-books`:租戶內有任何一本引用遊戲 → 遊戲「有庫存」(沒有操作者:租戶邊界上下文 + `existsInTenant`)。

### 例外出口的登記

| 登記檔(`apps/api/src/project/database/`) | 檔案與用途                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `org-reassign-callers.ts`                | `ticket-ledger.service.ts`:張換店、整本調貨                                                                                                                                                                                                                                                                 |
| `tenant-boundary-callers.ts`(邊界出口)   | `books.service.ts`(本編號租戶內唯一)、`book-game-usage.ts`(遊戲是否有本)                                                                                                                                                                                                                                    |
| `tenant-boundary-callers.ts`(邊界上下文) | `ticket-ledger.service.ts`(例外寫入、系統重算)、`books.service.ts` / `allocations.service.ts`(反查)、`book-game-usage.ts`(系統重算);庫存管理的 `inventory/inventory-view.service.ts`、`inventory-names.ts`、`inventory-actions.service.ts`(反查);合格銷售的 `dealers/sale-eligibility.ts`(反查,只讀關聯 id) |

### 錯誤碼

| code                | reason                               | 什麼時候                                                                                                                               |
| ------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `CONFLICT`          | `TICKET_ALREADY_PROCESSED`           | 條件更新沒命中(`extensions.ticketIds` 列出張)                                                                                          |
| `FORBIDDEN`         | `CROSS_STORE_NOT_ALLOWED`            | 跨店寫入不是把張移進自己看得到的店;報廢、撤銷報廢、從清單選的尋回、更正跳號的未售那張選到別店的張(`extensions.ticketIds` 列出不合的張) |
| `FORBIDDEN`         | `RECOVER_TARGET_NOT_OPERATING_STORE` | 刷到實體的尋回:回到的店不是操作者正在操作的店(見「尋回」)                                                                              |
| `VALIDATION_FAILED` | `STORE_OUTSIDE_TENANT`               | 點收分店不在操作者當前組織的租戶                                                                                                       |
| `VALIDATION_FAILED` | `BOOK_KEY_DUPLICATE`                 | 同一本點收兩次                                                                                                                         |
| `VALIDATION_FAILED` | `LAST_TICKET_NO_OUT_OF_RANGE`        | 迄號不在標準張數 ~ 999                                                                                                                 |
| `NOT_FOUND`         | —                                    | 遊戲、本或分店不存在 / 看不到                                                                                                          |
| `VALIDATION_FAILED` | `RECOVER_TARGET_NOT_STORE`           | 尋回:回到的不是店(有下層組織,例:最上層組織)                                                                                            |
| `VALIDATION_FAILED` | `TICKET_STATUS_NOT_ALLOWED`          | 報廢不是未售、撤銷報廢不是報廢、尋回不是待查 / 遺失、更正跳號不是一張跳號 + 一張未售、或未售那張被鎖定 / 在途(`extensions.ticketIds`)  |
| `VALIDATION_FAILED` | `SCRAP_NOT_ALLOWED`                  | 報廢:不是拆過的本在庫存的未售、沒被鎖的張(`extensions.scrapBlock`、`ticketIds`;張數店規格 7.8)                                         |
| `VALIDATION_FAILED` | `COUNT_STORE_SCAN_ONLY`              | 張數店的更正跳號:跳號那張沒有刷或手輸(`scanned`;7.10)                                                                                  |
| `VALIDATION_FAILED` | `NO_MATCH_PARTNER`                   | 張數店的更正跳號:要改標跳號的張是系統預設帶入的狀態,同位置沒有未售可以接手(7.10)                                                       |
| `VALIDATION_FAILED` | —(`fields: reasonKey / reasonNote`)  | 原因沒選、不是啟用中的選項,或選「其他」沒寫說明                                                                                        |
| `VALIDATION_FAILED` | `STORE_OPENING_CLOSED`               | 期初建檔已結束後還要建檔、作廢,或把未售改成期初已售                                                                                    |
| `VALIDATION_FAILED` | `BOOK_ON_PURCHASE`                   | 期初建檔:這本在有效的進貨單上(`extensions.serialNo`)                                                                                   |
| `VALIDATION_FAILED` | `OPENING_PLAN_INVALID`               | 期初建檔的張號不合(`extensions.openingProblem`:超出範圍、重複、沒放位置、整本都賣完、拆過的本跳號沒標齊)                               |
| `VALIDATION_FAILED` | `OPENING_NOT_VOIDABLE`               | 期初建檔作廢:不是期初建檔的本、已撤銷,或已有銷售或其他動作                                                                             |
| `CONFLICT`          | `STORE_OPENING_STATE_MISMATCH`       | 結束 / 重新開放時已經是那個狀態(別人剛按)                                                                                              |
| `FORBIDDEN`         | —                                    | 沒綁庫存管理(讀取)或沒有那條權限(寫入)                                                                                                 |

### 前端共用

- 編號解析 `parseTicketInput`(`@repo/domain/project/lottery`):背面編號 `5164-1-056527-099-0-6`(第 5、6 段不驗證)、正面編號 `056527-099` / `056527099`、正面條碼 `0056527099`,回 `{ format, gameCode?, printVersion?, bookNo(7 位), ticketNo(3 位) }`;沒有遊戲代號時由呼叫端依本店對到的遊戲決定。
- 張數格子 `apps/admin/src/components/project/lottery/TicketGrid/`(`TicketGrid`、`TicketCell` 十種狀態(含別店的張「其他分店」)、`TicketGridLegend`):狀態與顏色固定;可選的狀態、每種狀態的文字、圖例項目由使用處傳入。
- 條碼槍 `apps/admin/src/hooks/base/useScanner/`:`useScanner(purpose, handler)`、`registerDefaultScanHandler(handler)`、`injectScan(code)`;判斷門檻 `SCANNER_KEY_INTERVAL_MS = 30`(程式常數;字元間隔不超過 30ms)。

### 測試

`apps/api/src/project/lottery/tickets/tickets.test.ts`(帳本、本的建立、預計要給本數)、`apps/api/src/project/lottery/inventory/inventory.test.ts`(庫存管理的端點:張數店的本的未對號張數、時間軸對號的另一張、待查·遺失未對號依遊戲 × 責任分店 × 來源盤點一列、每列帶本的來源;更正跳號(同店 / 跨店接手分店、位置、單張成本)、尋回、報廢(只限拆過的本在庫存)、讀取放行、預計要給本數三處、庫存概況)、`apps/api/src/project/lottery/inventory/book-state.test.ts`(本的各種情況 C01–C16 的顯示狀態:列表 / 篩選 / 詳情頁首一致、本上張數 = 重數張;拆過的本再上檯面、整本調貨資格、盤點拆過在庫存的張;賣多本的指令數上限)、`apps/db-migrator/seeds/project/inventory.test.ts`(模組宣告與角色配方)、`packages/domain/src/project/lottery/*.test.ts`、`apps/api/src/project/lottery/store/store-count-moves.test.ts`(報廢只限庫存、撤銷報廢、張數店的更正跳號;張數店規格 16.6 SC1、SC2、SK1)、`BookPage.test.tsx`、`BookPageCorrections.test.tsx`(報廢停用的原因、撤銷報廢、[更正跳號] 先刷實體再點缺的那張)、`CountStoreInventory.test.tsx`(張數店:頁首剩 N 張(估算)、虛線格子不能選與圖例說明、時間軸對號 / 撤銷報廢、庫存列表「約」、待查·遺失的未對號一列與展開)、`InvestigationsTab.test.tsx`(待查·遺失手機卡片、期初建檔標籤)、`apps/api/src/project/lottery/inventory/inventory-stock-list.test.ts`(2026-12 客戶回饋:排序、停售日標示與篩選、合格銷售逐店與篩選、已入庫天數取最早與調入只算收貨店、期初批購資料與 [編輯批購資料]、依遊戲統計、看板卡片的甲類與合格銷售)、`StockTab.test.tsx`、`GameStatsDialog.test.tsx`、`OpeningPurchaseInfo.test.tsx`、`EditPurchaseDialog.test.tsx`、`TicketGrid.test.tsx`、`useScanner.test.tsx`。

## 使用者說明(help.md)

`apps/admin/src/md/module-help/project/additions/inventory.help.md`(租戶使用者看的說明;守詞彙表)。admin 元件測試:`InventoryPage.test.tsx`、`BookPage.test.tsx`、`book-cells.test.ts`(調貨中格子、天數);假 api `apps/admin/src/test/msw/project/lottery/inventory-handlers.ts`。
