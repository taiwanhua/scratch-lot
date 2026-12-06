# 經銷商管理(技術)

## 用途

刮刮樂的經銷商主檔:甲類(向公司批購)、乙類(有店面,可對應一家分店、登記牌租)與關係人(受託人、代理人、介紹人),以及三者之間的關聯、甲類的見簽、證照到期 / 牌租繳費提醒與側欄計數;以及批售客戶(向我們買整本的其他彩券行,不是經銷商)與農會(甲類多對一綁定)。需求來源:專案規格 3.1、3.2、3.4、5.2、5.3、5.4、5.6、21.2。

正本:`apps/db-migrator/seeds/project/dealers.ts`、`apps/api/src/project/lottery/dealers/`

## 模組 key 與畫面

| key                                       | 名稱         | sidebarType             | 路由                                         | 自有權限 |
| ----------------------------------------- | ------------ | ----------------------- | -------------------------------------------- | -------- |
| `dealers`                                 | 經銷商管理   | link(列表頁)            | `/dealers`                                   | 見權限表 |
| `dealers.view-page`                       | 經銷商詳情   | hidden                  | `/dealers/view-page/<id>`                    | 僅 `*`   |
| `dealers.create-page`                     | 新增經銷商   | hidden                  | `/dealers/create-page`                       | 僅 `*`   |
| `dealers.edit-page`                       | 編輯經銷商   | hidden                  | `/dealers/edit-page/<id>`                    | 僅 `*`   |
| `dealers.contacts`                        | 關係人       | hidden(權限容器,無路由) | —                                            | 見權限表 |
| `dealers.contacts.view-page`              | 關係人詳情   | hidden                  | `/dealers/contact-view-page/<id>`            | 僅 `*`   |
| `dealers.contacts.create-page`            | 新增關係人   | hidden                  | `/dealers/contact-create-page`               | 僅 `*`   |
| `dealers.contacts.edit-page`              | 編輯關係人   | hidden                  | `/dealers/contact-edit-page/<id>`            | 僅 `*`   |
| `dealers.wholesale-customers`             | 批售客戶     | hidden(權限容器,無路由) | —                                            | 見權限表 |
| `dealers.wholesale-customers.view-page`   | 批售客戶詳情 | hidden                  | `/dealers/wholesale-customer-view-page/<id>` | 僅 `*`   |
| `dealers.wholesale-customers.create-page` | 新增批售客戶 | hidden                  | `/dealers/wholesale-customer-create-page`    | 僅 `*`   |
| `dealers.wholesale-customers.edit-page`   | 編輯批售客戶 | hidden                  | `/dealers/wholesale-customer-edit-page/<id>` | 僅 `*`   |
| `dealers.farm-associations`               | 農會         | hidden(權限容器,無路由) | —                                            | 見權限表 |
| `dealers.farm-associations.view-page`     | 農會詳情     | hidden                  | `/dealers/farm-association-view-page/<id>`   | 僅 `*`   |
| `dealers.farm-associations.create-page`   | 新增農會     | hidden                  | `/dealers/farm-association-create-page`      | 僅 `*`   |
| `dealers.farm-associations.edit-page`     | 編輯農會     | hidden                  | `/dealers/farm-association-edit-page/<id>`   | 僅 `*`   |

列表頁一頁五個分頁(甲類 | 乙類 | 關係人 | 批售客戶 | 農會);關係人分頁要綁 `dealers.contacts`、批售客戶分頁要綁 `dealers.wholesale-customers`、農會分頁要綁 `dealers.farm-associations`。Figma:經銷商 95:14 的 DE-01–DE-14(平板 / 手機照規則 RW-01–04;農會與客戶回饋 2026-12 的變體見 `docs/project/figma-nodes.md`)。

正本:`apps/db-migrator/seeds/project/dealers.ts`、`apps/admin/src/app/project/module-pages.ts`

## 權限表

本模組**沒有 `view` 權限**(規格 3.2):進得去哪一頁看 `me.modules` 有沒有那個模組(ADR-0011),api 的讀取也以「綁了 `dealers`」守門(批售客戶以「綁了 `dealers.wholesale-customers`」、農會以「綁了 `dealers.farm-associations`」)。

| 權限 key                                                                                          | moduleId 指向      | 它是哪一頁的什麼                                                                                    |
| ------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------- |
| `dealers.*`、`dealers.contacts.*`、`dealers.wholesale-customers.*`、`dealers.farm-associations.*` | 各自的節點         | wildcard,seed 自動產生                                                                              |
| `dealers.create`                                                                                  | 經銷商管理(列表頁) | [+ 新增經銷商] + `createLotteryDealer`                                                              |
| `dealers.edit`                                                                                    | 經銷商管理(列表頁) | [編輯](含解約、關聯)、[登記見簽] + `updateLotteryDealer`、見簽兩支                                  |
| `dealers.show-last-purchase-base-date`                                                            | 經銷商管理(列表頁) | 欄位級:最近一次批購基準日看得到                                                                     |
| `dealers.edit-last-purchase-base-date`                                                            | 經銷商管理(列表頁) | 欄位級:最近一次批購基準日改得動                                                                     |
| `dealers.show-last-self-purchase-base-date`                                                       | 經銷商管理(列表頁) | 欄位級:最近一次本人批購基準日看得到                                                                 |
| `dealers.edit-last-self-purchase-base-date`                                                       | 經銷商管理(列表頁) | 欄位級:最近一次本人批購基準日改得動                                                                 |
| `dealers.show-personal-info`                                                                      | 經銷商管理(列表頁) | 欄位級:甲乙類的「基本資訊」(個資)看得到、搜得到身分證字號、填得了;沒有就不能新增經銷商              |
| `dealers.contacts.create`                                                                         | 關係人(容器)       | [+ 新增關係人] + `createLotteryDealerContact`                                                       |
| `dealers.contacts.edit`                                                                           | 關係人(容器)       | [編輯](含停用、身分)+ `updateLotteryDealerContact`                                                  |
| `dealers.contacts.show-contact-info`                                                              | 關係人(容器)       | 欄位級:關係人的「聯絡資訊」(個資)看得到、搜得到手機與身分證字號、填得了;沒有就不能新增關係人        |
| `dealers.wholesale-customers.create`                                                              | 批售客戶(容器)     | [+ 新增批售客戶] + `createLotteryWholesaleCustomer`                                                 |
| `dealers.wholesale-customers.edit`                                                                | 批售客戶(容器)     | [編輯](含停用、共用給)、[刪除] + `updateLotteryWholesaleCustomer`、`deleteLotteryWholesaleCustomer` |
| `dealers.farm-associations.create`                                                                | 農會(容器)         | [+ 新增農會] + `createLotteryFarmAssociation`                                                       |
| `dealers.farm-associations.edit`                                                                  | 農會(容器)         | [編輯](含停用、共用給)、[刪除] + `updateLotteryFarmAssociation`、`deleteLotteryFarmAssociation`     |

**開通時建立的角色**(規格 3.3;配方 `apps/db-migrator/seeds/project/onboarding/role-grants/dealers.ts`):總部管理 = 三層 `*` 全部;店長 = 綁列表、詳情、關係人分頁與關係人詳情、批售客戶分頁與批售客戶詳情、農會分頁與農會詳情(看得到,不含主檔修改、不含欄位級權限 —— 所以**看不到經銷商的基本資訊與關係人的聯絡資訊**);店員 = 不給。兩項個資權限掛在 `dealers`、`dealers.contacts` 底下,總部管理手上的 `*` 自動涵蓋,不需要權限 migration。

**農會是新節點**,既有租戶的角色要補授權:`apps/db-migrator/migrations/project/20261203120000_data_farm-association-role-grants.js`(照抄批售客戶的 `20261126120000_data_wholesale-role-grants.js`)—— 先補模組節點,再對**已綁 `dealers`** 的開通角色補:總部管理 = 農會四個節點全部 + `dealers.farm-associations.*`;店長 = 農會分頁與農會詳情(只看,J5)。沒綁 `dealers` 的角色(含租戶自己改過、拿掉經銷商管理的)不動。`down` 只拿掉本 migration 加的綁定與權限。租戶管理員副本由 `20261205120000_data_tenant-admin-new-modules.js` 補(已綁 `dealers` 補農會四個節點 + 各自的 `*`、已綁 `dealers.contacts` 補批售客戶四個;專案 ADR-0001)。

**個資權限(`dealers.show-personal-info`、`dealers.contacts.show-contact-info`)**:做法同兩個批購基準日的欄位級權限四件事 —— api 不回值(欄位缺席 = `null`)、寫入守門(`FIELD_FORBIDDEN`)、稽核 `[redacted]`、關鍵字不比對。範圍:

| 權限                                 | 欄位                                                                                  | 不在內                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `dealers.show-personal-info`         | 身分證字號、生日、電話、手機、email、通訊地址、戶籍地址、戶籍同通訊(甲類、乙類都一樣) | 姓名、證號(本來就經引用名稱出口露出)、備註、共用給 |
| `dealers.contacts.show-contact-info` | 同上(關係人的身分證字號、生日排在「聯絡資訊」區塊)                                    | 姓名、身分、狀態、備註                             |

身分證字號必填,所以沒有個資權限的人**不能新增**(api 直接 `FIELD_FORBIDDEN`,`fields: ["nationalId"]`;畫面不顯示新增鈕);編輯時任一個資欄位出現(含 `null`)就擋。進貨單選受託人的 lookup 來源 `lottery_dealer_contact` 不放手機(lookup 不分權限)。

**側欄計數**:角色綁了 `dealers` 就看得到數字(登記時不填 `requires`,底座預設以模組綁定判斷,不要求 `view`);總部管理與店長都有,數字照各自的可見範圍。

正本:`apps/db-migrator/seeds/project/dealers.ts`(`permissions`)

## 資料

八張表(地圖見 [docs/project/data-model.md](../../project/data-model.md),欄位逐欄註解在 schema 檔):

| collection                         | 用途                                                                                                                                                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lottery_dealers`                  | 經銷商(甲 / 乙);`orgId` = 建立者當時的組織;資料共用「可共用、預設不共用、可編輯」,另給對應分店看(`storeOrgId` 是 `org_lottery_dealer` 的副本,同交易寫入;ADR-0014);證號、身分證字號租戶內唯一(部分唯一索引,軟刪除不算) |
| `lottery_dealer_contacts`          | 關係人;身分多選(受託人 / 代理人 / 介紹人);身分證字號租戶內唯一                                                                                                                                                        |
| `lottery_dealer_signins`           | 見簽;唯一 `(dealerId, year, quarter)`;`orgId` 同經銷商                                                                                                                                                                |
| `lottery_relationships`            | 關聯(形狀比照底座 `business_relationships`);唯一 `(tenantId, type, firstId, secondId, meta.role)`,反查 `(tenantId, type, secondId)`                                                                                   |
| `lottery_wholesale_customers`      | 批售客戶;`orgId` = 建立者當時的組織;資料共用「可共用、預設不共用、可編輯」;證號有填時租戶內唯一(部分唯一索引);`label` = 下拉文字;狀態 `active` 往來中 / `inactive` 停用                                               |
| `lottery_wholesale_customer_locks` | 批售客戶的守門文件(一位客戶一筆,`customerId` 唯一、`version`,歸屬組織同客戶;比照 `lottery_vault_locks`):「送出批售單」與「刪除客戶」在交易裡都 `$inc`,互相衝突重跑                                                    |
| `lottery_farm_associations`        | 農會;`orgId` = 建立者當時的組織;資料共用「可共用、預設不共用、可編輯」;名稱、地址、電話、備註都選填,名稱可以重複;狀態 `active` 啟用 / `inactive` 停用;索引 `(tenantId, name)`(同名提醒)                               |
| `lottery_farm_association_locks`   | 農會的守門文件(一個農會一筆,`farmAssociationId` 唯一、`version`,不共用):「甲類綁定(新增 / 改成這個農會)」與「刪除農會」在交易裡都 `$inc`,互相衝突重跑 —— 刪除與綁定不會同時成功                                       |

**甲類綁農會**:欄位 `lottery_dealers.farmAssociationId`(多對一,`null` = 沒綁),索引 `(tenantId, farmAssociationId)`(刪除前的綁定檢查、農會詳情的綁定清單)。不走 `lottery_relationships`:沒有身分、上限與「解除」流程,只是甲類的一個屬性(規格 5.4 的例外)。

`lottery_relationships` 本模組用三種 type:`lottery_dealer_lottery_dealer_contact`(經銷商 → 關係人,`meta.role`)、`lottery_dealer_lottery_dealer`(甲類 → 乙類,共同銷售處所)、`org_lottery_dealer`(分店 → 乙類,對應分店)。`org_lottery_bank_account` 由帳戶管理在同一張表新增 type。關聯的 `orgId` = 所屬經銷商的 `orgId`;解除 = 軟刪除,唯一索引只算未刪除的列。

**批購日**:`lastPurchaseDate` / `lastSelfPurchaseDate` = max(基準日, 有效進貨單上最新的批購日期),由 `purchase-dates.ts` 的 `DealerPurchaseDates.recomputeDealerPurchaseDates(session, tenantId, dealerId, actorId?)` 寫(`actorId` = 讓日期變了的人,寫進 `updatedBy`;沒有 = 系統身分)。本模組在基準日變動時呼叫;進貨單在送出 / 駁回 / 作廢時呼叫,並以 `registerSource(source)` 提供進貨單那一份候選日期。

**lookup 來源 `lottery_dealer`**:欄位 `name`、`licenseNo`、`type`;可篩 `status`(`active` / `suspended` / `terminated`)、`type`(`a` / `b`);權限 `null`(可見範圍內公開)。

**lookup 來源 `lottery_wholesale_customer`**:選項文字 = `label`(「店名 · 電話」,沒填電話只有店名;寫入時由 `@repo/domain` 的 `wholesaleCustomerLabel` 算好存進欄位),另有 `storeName`、`phone`、`licenseNo`、`contactName`;關鍵字比對 `label`、證號、聯絡人;可篩 `status`(「只列往來中」由使用它的表單帶固定條件 `status: "active"`,可攜);權限 `null`,範圍照可見範圍 + 共用。

正本:`apps/api/src/project/database/lottery-dealers/`、`apps/api/src/project/lookup-providers.ts`

## 規則

- **類型**建立後唯讀;甲類才有的欄位(兩個批購基準日、共同銷售處所、受託人)與乙類才有的欄位(店面、牌租、對應分店)給錯類型 → `NOT_FOR_TYPE`。
- **關聯上限**:甲類代理人 2、受託人 2、介紹人 1;乙類代理人 2、介紹人 1、不能有受託人。**新掛上**的關係人要有那個身分且啟用中;經銷商本人(身分證字號相同)不能登記;同一人對同一經銷商可同時擔任多種身分。已掛上的關係人之後停用,關聯保留。
- **共同銷售處所**:只能選乙類、新選的不能是解約的;甲類要先有共同銷售處所才能設代理人。移除共同銷售處所但還有代理人 → `CONFLICT`(`AGENTS_REQUIRE_CO_SALES`,列出代理人);帶 `releaseAgents: true` 重送一併解除。
- **對應分店**:只有乙類;要是租戶底下的組織(不是最上層組織本身);一對一,已被其他乙類對應 → `STORE_OCCUPIED`。乙類可以不選(畫面提醒)。
- **牌租**:有週期就要繳費日;週期是季或年時起算月份必填;由季 / 年改成月時起算月份寫回 null。繳費日 = 每期第一個月的第 N 日,那個月沒有這一天用月底。
- **關係人取消身分**:那個身分還有關聯 → `CONFLICT`(`ROLE_IN_USE`,只列操作者看得到的經銷商上的關聯,看不到的只回筆數 `hiddenCount`,畫面提示「另有 N 筆你看不到的關聯也會一起解除」);帶 `releaseRelationships: true` 重送一併解除 —— 這是**例外寫入**:看不到的經銷商上的關聯以租戶為邊界解除(`dealer-links.service.ts` 的 `releaseContactRoles`)。
- **資料共用(ADR-0014)**:經銷商看得到 = 可見範圍、共用給(`shareOrgs`,編輯頁「共用給」欄位,要 `dealers.edit`)、或乙類的對應分店。共用進來的只能看(`isShared`、`abilities` 全 false、寫入 `NOT_FOUND`)。看得到經銷商就看得到它的關聯與引用的名稱(關聯列以租戶為邊界讀;名稱經 `findRefsInTenant`)。租戶內唯一(證號、身分證字號)與對應分店是否已被占用以 `existsInTenant` 檢查;共同銷售人數、已被對應的分店、關係人掛在哪些經銷商以租戶為邊界反查(`tenantBoundaryContext`)。別租戶一律看不到。
- **批售客戶**(規格 21.2):店名必填、可以重複(同名只提醒、不擋:以整個租戶查同名,只回店名與電話,操作者看不到的那一筆不回電話;要有 `create` 或 `edit`);證號選填,有填時租戶內唯一(`existsInTenant` + 部分唯一索引,只算有填、未刪除的)。資料共用「可共用、預設不共用、可編輯」,「共用給」要 `dealers.wholesale-customers.edit`,共用進來的只能看。刪除用 `edit`:被任何批售單(含草稿)引用 → `WHOLESALE_CUSTOMER_IN_USE`,只能停用。不算側欄計數、不寄提醒。
- **批售客戶與批售單的接點**:`wholesale-customer-documents.ts` 的 `WholesaleCustomerDocuments.registerSource({ lastShippedAt, isReferenced })`,由批售單的功能在 `onModuleInit` 登記(`apps/api/src/project/lottery/wholesale/wholesale-registrations.ts`):最近一次批售日 = 已完成批售單的「批售」事件時間(整個租戶、作廢的不算);`isReferenced` 在刪除的交易裡呼叫,問整個租戶、含草稿與駁回 / 作廢。刪除與送出批售單同時發生時,兩個交易在守門文件上衝突(`serialize`),重跑的一方看得到對方。存草稿沒有掛接點、碰不到守門文件:極短的時間差裡可能留下一張指到已刪除客戶的**草稿**,它送不出去(送出時引用讀不到),改選客戶就好。
- **農會**(客戶回饋 2026-12,規格 5.6):名稱、地址、電話、備註選填,狀態必填;名稱可以重複(同名只提醒、不擋,J6;以整個租戶查同名,只回名稱與電話,操作者看不到的那一筆不回電話;要有 `create` 或 `edit`);電話只能數字。資料共用同批售客戶,「共用給」要 `dealers.farm-associations.edit`。名稱沒填時畫面以電話、地址、「(未命名)」依序代替。
- **甲類綁農會(J4)**:只有甲類(乙類送 `farmAssociationId` → `NOT_FOR_TYPE`);新綁的農會要讀得到(看不到 / 不存在 → `REFERENCE_NOT_FOUND`)且啟用中(`FARM_ASSOCIATION_INACTIVE`);已綁的之後停用,綁定保留、改甲類其他欄位不受影響。綁定時在同一交易對守門文件 `$inc`(`farm-association-locks.ts`,以 `tenantBoundaryContext` 讀寫:共用進來的操作者也看得到私有的守門文件)。api 不要求綁定者有 `dealers.farm-associations`,畫面只在綁了它時才顯示挑選器(沒綁就不送,原本綁的不動)。
- **刪除農會**:用 `edit`;交易裡先 `$inc` 守門文件,再以 `existsInTenant` 問整個租戶有沒有甲類綁定(含操作者看不到的)→ 有就 `FARM_ASSOCIATION_IN_USE`,只能停用。和綁定同時發生時兩個交易在守門文件上衝突,重跑的一方看得到對方。農會不算側欄計數、不寄提醒。
- **沒有刪除**:經銷商只能解約、關係人只能停用(批售客戶沒被引用、農會沒被綁定可以刪除);解約 / 停用後不能再被選取(挑選器帶 `selectable` / `status: ACTIVE`),既有關聯保留。
- **主檔與關聯同一個交易**;每一筆關聯的新增 / 解除各寫一筆稽核。
- **見簽**:每年每季一筆;見簽日不限定落在該季;已過沒登記的季別 `MISSING`(警告色)、本季沒登記 `OPEN`、未到 `NOT_STARTED`(不能登記)。
- **側欄計數 `dealers`**:操作者可見範圍內、不是解約的經銷商中,證照到期日 ≤ 今天 + 30 天(含已過期),或甲類的最近一次批購日 / 本人批購日距今超過 180 天(都無紀錄的不算);同一位只算一次。「今天」以租戶時區計。新增 / 編輯後對操作者送 `badge:dealers`。
- **提醒(B14)**:排程工作 `lottery.dealer-reminders`(每 15 分鐘;以 `tenantBoundaryContext` 逐租戶讀)對每個租戶、每位不是解約的經銷商判斷 `scheduleHitAt`:證照到期(預設到期日前 30、7、0 天 09:00;過期後不再寄)、牌租繳費提醒(乙類,預設繳費日前 3、0 天 09:00)。事件組織 = 乙類的對應分店,甲類或沒有對應分店 = 租戶;`dedupeKey` 帶經銷商、目標日與時點;連結到那位經銷商的詳情頁(`lottery-dealer`,`lottery-notifications.md`「連結」)。提醒時間由通知設定頁調整(規格 3.5)。

正本:`apps/api/src/project/lottery/dealers/dealer-links.service.ts`、`dealers.service.ts`、`dealer-reminders.service.ts`、`dealer-badge.ts`、`farm-associations.service.ts`、`farm-association-locks.ts`

## api 介面

| 端點                                                                                                                        | 守門                                                       | 說明                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lotteryDealers(input)`                                                                                                     | 綁 `dealers`                                               | 清單:`type` 必填;`keyword`(證號、姓名、店名、身分證字號;身分證字號要 `show-personal-info`)、`status`、`farmAssociationId`(甲類綁的農會)、`selectable`、`purchaseOverDays`、`currentQuarterSigned`、`licenseState`、分頁 |
| `lotteryDealer(id)`                                                                                                         | 綁 `dealers`                                               | 單筆;看不到 → `NOT_FOUND`                                                                                                                                                                                               |
| `lotteryDealerSignins(dealerId, year)`                                                                                      | 綁 `dealers`                                               | 某年四季(一定四筆)                                                                                                                                                                                                      |
| `lotteryDealerCoSellers(dealerId)`                                                                                          | 綁 `dealers`                                               | 乙類的共同銷售人(整個租戶,反查)                                                                                                                                                                                         |
| `lotteryOccupiedStores`                                                                                                     | 綁 `dealers`                                               | 已對應乙類的分店(整個租戶)                                                                                                                                                                                              |
| `createLotteryDealer(input)` / `updateLotteryDealer(input)`                                                                 | `dealers.create` / `edit`                                  | 主檔 + 關聯                                                                                                                                                                                                             |
| `registerLotteryDealerSignin(input)` / `updateLotteryDealerSignin(input)`                                                   | `dealers.edit`                                             | 見簽                                                                                                                                                                                                                    |
| `lotteryDealerContacts(input)` / `lotteryDealerContact(id)`                                                                 | 綁 `dealers`                                               | 關係人清單(`keyword` 比對姓名、手機、身分證字號;手機與身分證字號要 `show-contact-info`;`role`、`status`)/ 單筆                                                                                                          |
| `createLotteryDealerContact(input)` / `updateLotteryDealerContact(input)`                                                   | `dealers.contacts.create` / `edit`                         | 關係人                                                                                                                                                                                                                  |
| `lotteryWholesaleCustomers(input)` / `lotteryWholesaleCustomer(id)`                                                         | 綁 `dealers.wholesale-customers`                           | 批售客戶清單(`keyword` 比對店名、證號、聯絡人、電話;`status`)/ 單筆;`lastWholesaleAt` 讀取時算,`null` = 無紀錄                                                                                                          |
| `lotteryWholesaleCustomerSameNames(input)`                                                                                  | 綁 `dealers.wholesale-customers` 且持有 `create` 或 `edit` | 同名提醒:整個租戶店名完全相同、未刪除的(店名、電話;看不到的不回電話);`excludeId` = 編輯中的那一筆                                                                                                                       |
| `createLotteryWholesaleCustomer(input)` / `updateLotteryWholesaleCustomer(input)` / `deleteLotteryWholesaleCustomer(input)` | `dealers.wholesale-customers.create` / `edit` / `edit`     | 批售客戶;編輯缺席 = 不動、`null` = 清空(店名、狀態 `null` 視同缺席);共用進來的寫入 `NOT_FOUND`                                                                                                                          |
| `lotteryFarmAssociations(input)` / `lotteryFarmAssociation(id)`                                                             | 綁 `dealers.farm-associations`                             | 農會清單(`keyword` 比對名稱、地址、電話;`status`)/ 單筆;`boundDealerCount` = 綁定的甲類中操作者看得到的人數(讀取時算)                                                                                                   |
| `lotteryFarmAssociationSameNames(input)`                                                                                    | 綁 `dealers.farm-associations` 且持有 `create` 或 `edit`   | 同名提醒:整個租戶名稱完全相同、未刪除的(名稱、電話;看不到的不回電話);`excludeId` = 編輯中的那一筆                                                                                                                       |
| `createLotteryFarmAssociation(input)` / `updateLotteryFarmAssociation(input)` / `deleteLotteryFarmAssociation(input)`       | `dealers.farm-associations.create` / `edit` / `edit`       | 農會;文字欄位缺席與 `null` 同義(新增)、編輯缺席 = 不動、`null` = 清空;狀態 `null` 視同缺席;共用進來的寫入 `NOT_FOUND`                                                                                                   |

**input 的缺席 / `null`(GQL-06)**:

- 新增:選填欄位缺席與 `null` 同義;兩個批購基準日**有值**才要 `edit-` 權限,`null` 視同缺席。沒有個資權限(經銷商 `show-personal-info`、關係人 `show-contact-info`)一律 `FORBIDDEN` + `FIELD_FORBIDDEN`(身分證字號必填)。
- 編輯:**缺席 = 不動、`null` = 清空**(落庫 `$set: null`);必填欄位(證號、姓名、狀態、證照兩個日期、身分證字號;關係人的姓名、身分、身分證字號、狀態)送 `null` 視同缺席。關聯清單送 `[]` = 全部解除;`coSalesDealerId` / `storeOrgId` / `farmAssociationId` 送 `null` = 解除。兩個批購基準日**只要出現**(含 `null`)就要對應的 `edit-` 權限,否則 `FORBIDDEN` + `reason: FIELD_FORBIDDEN`;個資欄位同理,只要出現就要個資權限。
- 日期一律是時點(租戶時區那一天 00:00;admin 以 `lib/base/form-engine/local-day.ts` 換算)。

**輸出**:

- `lastPurchaseBaseDate` / `lastSelfPurchaseBaseDate`:沒有對應的 `show-` 權限時回 `null`(api 不放進回傳物件),前端依權限集決定顯示,不拿值猜權限。
- 個資欄位(經銷商的基本資訊、關係人的聯絡資訊;見「權限表」):沒有個資權限時都回 `null`(含 `nationalId`、`residentialSameAsMailing`),同上。
- `lastPurchaseDate` / `lastSelfPurchaseDate`:顯示值(max(基準日, 進貨單));`null` = 無紀錄。`daysSince…` 以租戶時區的今天算。
- `licenseState`:`OK` / `EXPIRING`(30 天內到期,含當天)/ `EXPIRED`。
- 系統資訊(經銷商、關係人都有):`ownerOrgName`(`orgId` 的組織名稱,以租戶的組織樹讀;共用進來的也讀得到)、`createdAt` / `createdBy`、`updatedAt` / `updatedBy`(`baseFieldsPlugin` 的欄位,不查稽核紀錄)。重算批購日只在日期真的變了才寫;修改者 = 讓日期變了的人:經銷商管理觸發的是改基準日的人,進貨單觸發的是送出 / 駁回 / 作廢那張進貨單的人(事後動作的 `actorId`);沒有登入主體的動作(排程等)才是系統身分寫入(修改者清空)。
- `abilities`:**已含權限判斷**(業務模組那一種,GQL-07),前端直接用:`canEdit` = 持有 `dealers.edit`;`canEditLastPurchaseBaseDate` / `canEditLastSelfPurchaseBaseDate` = 甲類且持有對應的 `edit-`。關係人的 `abilities.canEdit` = 持有 `dealers.contacts.edit`。
- `farmAssociation`(甲類):`{ id, name, phone, status }`,經 `findRefsInTenant` 讀(看得到甲類就看得到它綁的農會名稱,不管農會本身看不看得到);沒綁 = `null`。
- `CONFLICT` 的 `extensions.relationships`:`[{ role, dealerId, dealerName, licenseNo, contactId, contactName }]`,`role` 是落庫的小寫值。

正本:`apps/api/src/project/lottery/dealers/dto/`、`models/`、`packages/graphql/src/documents/project/lottery/dealers.graphql`

## admin 頁面

| 頁                                    | 內容                                                                                                                                                                                                                                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 列表(`DealersPage`)                   | `PageTabs` 甲類 / 乙類 / 關係人(`?tab=`,篩選在 `?list=`,切分頁清回預設);右上新增鈕跟著分頁換,沒有 `create` 權限不顯示。甲類有快速篩選與三個篩選;甲類、乙類都有「證照到期」欄(`LicenseExpiryTag`,色同詳情頁)與證照快速篩選 / 篩選;三個分頁都有關鍵字搜尋(`keyword`,同步進 `?list=`) |
| 經銷商詳情(`DealerViewPage`)          | 頂部列([← 返回列表] …… [編輯](`abilities.canEdit`),REACT-16)+ 標頭摘要、區塊(檢視時收合;系統資訊 = `SystemInfoFields`,與關係人詳情共用)、詳情分頁(`dealer-detail-tabs.ts` 登記:甲類 見簽紀錄、乙類 共同銷售人)                                                                     |
| 新增 / 編輯(`DealerFormPage`)         | 新增頁第一步選類型;區塊 ①經銷商資訊 ②店面(乙類)③牌租(乙類,收合 + 摘要)④基本資訊(編輯頁收合);欄位級權限欄沒有 `show-` 不顯示、沒有 `edit-` 唯讀;沒有 `show-personal-info` 時基本資訊整塊不顯示、不送,排在同一塊的備註與共用給改放「備註」區塊(詳情頁同);移除共同銷售處所的確認框    |
| 關係人詳情 / 新增 / 編輯              | 區塊 ①基本資料(姓名、身分、狀態)②聯絡資訊(身分證字號、生日、電話、手機、email、地址;沒有 `show-contact-info` 整塊不顯示)③備註 ④系統資訊;詳情列出關聯的經銷商;取消身分的確認框;關係人分頁沒有 `show-contact-info` 時不顯示手機欄、關鍵字只比對姓名                                  |
| 批售客戶分頁(`WholesaleCustomersTab`) | 篩選 狀態、關鍵字(平板 / 手機的狀態收進 [篩選] 抽屜);欄位 店名、證號、聯絡人、電話、狀態、最近一次批售日(無紀錄);手機每列一張卡片                                                                                                                                                  |
| 批售客戶詳情 / 新增 / 編輯            | 詳情:標頭摘要 + 分頁「基本資料」(①基本資料 ②備註 ③系統資訊,收合);新增 / 編輯:①基本資料(含「共用給」)②備註;店名欄下方同名提醒(不擋);編輯頁左下 [刪除](先確認;被引用時 Snackbar 提示改成停用)                                                                                        |
| 農會分頁(`FarmAssociationsTab`)       | 篩選 狀態、關鍵字(平板 / 手機的狀態收進 [篩選] 抽屜);欄位 農會名稱、地址、電話、綁定的甲類(N 位)、狀態、備註;手機每列一張卡片                                                                                                                                                      |
| 農會詳情 / 新增 / 編輯                | 詳情:標頭(名稱、狀態、「電話 X · 綁定 N 位甲類」)+ 分頁「基本資料」(①基本資料 ②備註 ③系統資訊,收合)                                                                                                                                                                                | 「綁定的甲類」(`BoundDealersTab`:`lotteryDealers` 帶 `type: A, farmAssociationId`);新增 / 編輯:①基本資料(名稱、地址、電話、狀態*、共用給)②備註;名稱欄下方同名提醒(不擋);編輯頁左下 [刪除](被綁定時提示改成停用) |
| 甲類的農會                            | 綁了 `dealers.farm-associations` 才出現:甲類清單「農會」欄與篩選、甲類表單選填挑選器(`FarmAssociationPicker`,只列啟用中;原本綁的已停用照樣顯示)、甲類詳情的標頭摘要與「經銷商資訊」區塊                                                                                            |

欄位錯誤(新增 / 編輯、關係人、見簽登記):原因寫在欄位正下方 —— 格式錯寫該欄的格式要求(證號 8 碼數字、身分證字號 1 碼英文 + 9 碼數字、長度上限……),api 帶了 `reason` 寫原因(證號重複、人數上限、分店已被對應……);頁面底部只留通用句(REACT-18;`dealer-field-errors.ts`)。

批售客戶詳情的「批售紀錄」(`CustomerWholesalesTab`:單號、出貨分店、本數、批售金額、已收、狀態)由批售單的功能追加到 `apps/admin/src/pages/project/lottery/dealers/WholesaleCustomerViewPage/wholesale-customer-detail-tabs.ts`(要 `purchasing.wholesale.view`);只有「基本資料」時不顯示分頁籤。

詳情頁的其他分頁由各自的功能追加到 `apps/admin/src/pages/project/lottery/dealers/DealerViewPage/dealer-detail-tabs.ts`:甲類 批購紀錄(進貨單)、乙類 預計要給本數與在店庫存(庫存管理)。

正本:`apps/admin/src/pages/project/lottery/dealers/`

## 錯誤碼

只用通用碼(GQL-04),細分原因放 `extensions.reason`:

| code                | reason                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FORBIDDEN`         | 無 reason(沒權限 / 沒綁模組);`FIELD_FORBIDDEN`(寫了沒有 `edit-` 權限的欄位級權限欄)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `NOT_FOUND`         | 可見範圍外或不存在                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `VALIDATION_FAILED` | 無 reason(格式;`fields` 一次列出);`LICENSE_NO_DUPLICATE`、`NATIONAL_ID_DUPLICATE`、`NOT_FOR_TYPE`、`RENT_DUE_DAY_REQUIRED`、`RENT_START_MONTH_REQUIRED`、`ROLE_LIMIT`、`TRUSTEE_NOT_ALLOWED`、`CONTACT_REPEATED`、`CONTACT_ROLE_MISMATCH`、`CONTACT_DISABLED`、`SELF_RELATION`、`AGENT_REQUIRES_CO_SALES`、`CO_SALES_NOT_CLASS_B`、`DEALER_TERMINATED`、`STORE_OCCUPIED`、`STORE_NOT_BRANCH`、`REFERENCE_NOT_FOUND`、`SIGNIN_DUPLICATE`、`SIGNIN_QUARTER_NOT_STARTED`、`WHOLESALE_LICENSE_NO_DUPLICATE`、`WHOLESALE_CUSTOMER_IN_USE`(`fields: ["id"]`)、`FARM_ASSOCIATION_IN_USE`(`fields: ["id"]`)、`FARM_ASSOCIATION_INACTIVE`(`fields: ["farmAssociationId"]`) |
| `CONFLICT`          | `AGENTS_REQUIRE_CO_SALES`、`ROLE_IN_USE`(附 `relationships`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

正本:`apps/api/src/project/lottery/dealers/dealers-error.ts`

## 稽核

| 動作                                                      | targetType                   | before / after                                                                             |
| --------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------ |
| `lottery-dealer.create` / `.edit`                         | `lottery_dealer`             | 有變的欄位(`farmAssociationId` 記 id 字串);兩個批購基準日與基本資訊(個資)一律 `[redacted]` |
| `lottery-dealer-contact.create` / `.edit`                 | `lottery_dealer_contact`     | 有變的欄位;聯絡資訊(個資)一律 `[redacted]`                                                 |
| `lottery-dealer-signin.create` / `.edit`                  | `lottery_dealer_signin`      | 年、季、見簽日、備註                                                                       |
| `lottery-relationship.create` / `.delete`                 | `lottery_relationship`       | `{ type, firstId, secondId, role? }`                                                       |
| `lottery-wholesale-customer.create` / `.edit` / `.delete` | `lottery_wholesale_customer` | 新增:有值的欄位;編輯:有變的欄位、`shareOrgs`;刪除:刪除前的值                               |
| `lottery-farm-association.create` / `.edit` / `.delete`   | `lottery_farm_association`   | 同批售客戶                                                                                 |

## 批次匯入甲類

客戶給的甲類名單(Excel 等)用 db-migrator 的 `import-dealers` 指令匯入,不直接寫資料庫。寫法同開通腳本(`lottery-onboarding.md`):以登入的帳號只走既有 GraphQL(`createLotteryFarmAssociation`、`createLotteryDealer`),格式、唯一性、權限、農會守門與操作紀錄都照 api;租戶短碼檢查沿用開通的「租戶」一步。

```
pnpm --filter @repo/db-migrator import-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --file=<匯入資料 JSON 檔>          # 試跑(只讀)
pnpm --filter @repo/db-migrator import-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> --file=<匯入資料 JSON 檔> --apply  # 寫入
```

- **匯入資料檔**:形狀見 `apps/db-migrator/seeds/project/dealer-import/plan.ts`(`farmAssociations` 農會名稱清單、`classADealers` 甲類;日期 `YYYY-MM-DD`)。檔案含經銷商個資:只放操作者自己的電腦,不進 repo、不貼進對話;出現名稱含 password 的欄位就拒絕。
- **帳號**:要能新增經銷商、看得到經銷商個資(`dealers.show-personal-info`)、新增農會 —— 總部管理或租戶管理員。看不到身分證字號就在寫入前停下。密碼在終端機輸入。
- **冪等**:農會以名稱找回(已存在就沿用,不改;停用中的會提示,綁定會被擋下);甲類以證號找回(已存在就跳過,不改它的資料)。重跑只補缺的。
- **試跑**:不加 `--apply` 只讀,列出每一筆會怎麼處理;會建立的甲類逐筆列出全部欄位(含個資,只在操作者自己的終端機),方便核對。
- 身分證字號已被其他經銷商(含乙類)使用、或 api 擋下的那一筆記為失敗並繼續下一筆,最後列出;身分證衝突的訊息不印身分證字號。有失敗時指令以非 0 結束。
- 建立的資料歸屬登入者當時的組織(可見範圍,ADR-0005)。

**批次設定共用給**:`share-dealers` 把登入者可見範圍內的全部甲類「共用給」**加上**「租戶與下層組織」(`{ orgId: 租戶, includeDescendants: true }`),原本的其他共用對象保留;`unshare-dealers` 是反向,只**拿掉**這一筆。兩支都只送 `updateLotteryDealer` 的 `id`、`shareOrgs`(其他欄位不動、照常寫操作紀錄),要 `dealers.edit`;已經是目標狀態的跳過,可來回重跑;共用進來的(只能看)跳過並列出;不加 `--apply` 是試跑。api 沒有批次更新,指令一次並行 10 支。

```
pnpm --filter @repo/db-migrator share-dealers   --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> [--apply]
pnpm --filter @repo/db-migrator unshare-dealers --api-url=<api 網址> --tenant=<租戶短碼> --account=<帳號> [--apply]
```

正本:`apps/db-migrator/seeds/project/dealer-import/`

## 測試

- api:`apps/api/src/project/lottery/dealers/dealers.test.ts`(新增 / 讀取、關聯上限與身分每條一個、共同銷售處所與代理人、解約 / 停用後不能被選、對應分店一對一、欄位級權限四件事、沒有權限、可見範圍)、`dealer-personal-info.test.ts`(個資權限的四件事:經銷商與關係人各一組)、`dealer-schedule.test.ts`(證照到期與牌租提醒的時間點(注入排程時點)、見簽、側欄計數情境表)
- api(批售客戶):`wholesale-customers.test.ts`(CRUD、稽核、證號唯一、同名、清單、權限、可見範圍與共用、引用檢查接點)、`wholesale-customer-lookup.test.ts`(選項文字、只列往來中、共用)
- api(農會):`farm-associations.test.ts`(CRUD、稽核、同名、清單、甲類綁定(乙類 `NOT_FOR_TYPE`、停用不能新選)、被綁定不能刪(含看不到的甲類)、守門文件版本號、刪除與綁定同時發生、索引、權限、共用)
- domain:`packages/domain/src/project/lottery/wholesale-customer.test.ts`
- db-migrator:`apps/db-migrator/seeds/project/dealers.test.ts`(模組宣告、開通時建立的角色)、`seeds/project/dealer-import/dealer-import.test.ts`(匯入資料檔的格式、試跑只讀、冪等重跑、試跑列出全部欄位、身分證衝突不印值、租戶短碼與個資權限檢查;假 api)、`dealer-share.test.ts`(共用給加上 / 拿掉的計算、share 再 unshare 回原狀、共用進來跳過、失敗繼續)、`src/project/farm-association-role-grants-migration.test.ts`(既有租戶補授權)
- admin:`apps/admin/src/pages/project/lottery/dealers/**/*.test.tsx`(按鈕依權限、欄位級權限的顯示 / 唯讀、確認框、見簽登記);假 api `apps/admin/src/test/msw/project/dealers-handlers.ts`、`wholesale-customers-handlers.ts`、`farm-associations-handlers.ts`

## 使用者說明(help.md)

`apps/admin/src/md/module-help/project/additions/dealers.help.md`

## 平台視角備註

站在根組織的操作者沒有租戶(`tenantId = null`),租戶內唯一與占用的判斷以 `tenantId = null` 為邊界;根組織沒有經銷商提醒。
