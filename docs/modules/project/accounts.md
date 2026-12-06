# 帳戶管理(技術)

## 用途

刮刮樂的錢(專案規格第 9 章、10.1–10.4):**銀行帳戶與交易**、**即時現金帳與現金流水**、**收付機制**(進貨單、調貨單、批售單的付款 / 退款 / 收款)、**待結清款項**、**客戶代墊款**(專案規格 10.5)、**銀未兌**(客戶回饋 2026-12 B5–B9:客人到銀行兌獎前店先墊錢)與**關帳**(整個租戶某月的鎖帳)。一頁六個分頁(銀行帳戶 | 即時現金帳 | 待結清款項 | 客戶代墊款 | 銀未兌 | 關帳)。

銀行交易與現金流水是跨功能共用的帳本:店面的出庫 / 投庫 / 存銀行 / 退貨退款 / 現金更正、調貨的現金收付、帳戶管理提領時選了現金去向的「銀行提領」都寫進同一組流水;進貨單、調貨單以收付機制登記後寫進同一組交易。

正本:`apps/db-migrator/seeds/project/accounts.ts`、`packages/domain/src/project/lottery-accounts/`

## 模組 key 與畫面

| key                              | 名稱               | sidebarType  | 路由                                   | 說明                                                                                                                                                                                                                  |
| -------------------------------- | ------------------ | ------------ | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts`                       | 帳戶管理           | link(列表頁) | `/accounts`                            | 分頁 銀行帳戶 \| 即時現金帳 \| 待結清款項 \| 客戶代墊款 \| 銀未兌 \| 關帳(銀未兌 AC-10 `1070:90025`、登記 AC-11a、已領獎 AC-11b;Figma AC-01 93:17、AC-04 93:834、AC-05 93:1143、AC-06 93:1417;關帳彈窗 AC-07 93:1664) |
| `accounts.view-page`             | 銀行帳戶詳情       | hidden       | `/accounts/view-page/<id>`             | 餘額卡、交易清單、帳戶設定(AC-02 93:400);新增帳戶 / 登記交易 / 沖正是彈窗(AC-03a / b / c)                                                                                                                             |
| `accounts.customer-advance-page` | 客戶代墊款帳戶詳情 | hidden       | `/accounts/customer-advance-page/<id>` | 餘額(+ 客戶欠店 / 店欠客戶)、期間增加 / 減少、交易清單(只能沖正)、帳戶設定(AC-09 `1070:90407`);分頁是 AC-08 `1070:89653`                                                                                              |

- 側欄順序 `order: 40`、圖示 `business`;側欄數字 = 待結清款項的筆數(見「規則」)。
- 分頁**不是模組節點**:各看一條 `view-*` 權限(`PageTabs` 的 `permission`);只剩一個時不顯示分頁籤。
- `SettlementPanel`(`apps/admin/src/components/project/lottery/SettlementPanel/`)給進貨單、調貨單的檢視頁用(Figma PU-07 127:2714 / 127:26961 / 127:27369),待結清款項頁的按鈕開同一個付款視窗。

正本:`apps/db-migrator/seeds/project/accounts.ts`、`apps/admin/src/app/project/module-pages.ts`

## 權限表

規格 3.2 的 `accounts` **沒有 `view`**:進不進得去看模組本身;分頁各一條權限。

| 權限 key                                 | moduleId 指向 | 它是哪一頁的什麼                                                                                                                                      |
| ---------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<每個節點>.*`                           | 各節點        | wildcard;seed 自動產生                                                                                                                                |
| `accounts.view-bank-accounts`            | `accounts`    | 銀行帳戶分頁、帳戶詳情、`lotteryBankAccounts` / `lotteryBankAccount` / 交易清單                                                                       |
| `accounts.create-bank-account`           | `accounts`    | [+ 新增帳戶] + `createLotteryBankAccount`                                                                                                             |
| `accounts.edit-bank-account`             | `accounts`    | 帳戶設定、[設定使用組織]、停用 / 啟用、沒有交易時 [刪除帳戶](abilities `canEdit` / `canDelete`)                                                       |
| `accounts.record-bank-transaction`       | `accounts`    | [登記交易] + 單據候選 `lotterySettlementCandidates` + 提領的現金去向分店 `lotteryBankAccountVaultStores`                                              |
| `accounts.reverse-bank-transaction`      | `accounts`    | 交易清單的 [沖正](掛在單據上的交易另要那一邊的收付權限,見「交易」沖正)                                                                                |
| `accounts.view-cash`                     | `accounts`    | 即時現金帳分頁 + `lotteryCashLedger` / `lotteryCashMovement`                                                                                          |
| `accounts.view-outstanding`              | `accounts`    | 待結清款項分頁 + 側欄數字;每列按鈕沿用單據的權限(進貨單 `settle`、調貨單 `pay` / `receive`、批售單 `receive`)                                         |
| `accounts.view-customer-advances`        | `accounts`    | 客戶代墊款分頁、帳戶詳情、`lotteryCustomerAdvanceAccounts` / `lotteryCustomerAdvanceAccount` / `lotteryCustomerAdvanceTransactions`                   |
| `accounts.edit-customer-advance-account` | `accounts`    | [+ 新增客戶帳戶]、帳戶設定、停用 / 啟用、沒有交易時刪除(新增與編輯同一條權限)                                                                         |
| `accounts.reverse-customer-advance`      | `accounts`    | 客戶代墊款交易的 [沖正](`reverseLotteryCustomerAdvance`)                                                                                              |
| `accounts.view-unredeemed-prizes`        | `accounts`    | 銀未兌分頁與詳情(`lotteryUnredeemedPrizes` / `lotteryUnredeemedPrize`,照片簽名網址)                                                                   |
| `accounts.record-unredeemed-prize`       | `accounts`    | [+ 登記銀未兌]、[已領獎](`record` / `claimLotteryUnredeemedPrize`、帳戶選項 `lotteryUnredeemedPrizeAccounts`)、店面兌獎超過 5,000 的 [登記銀未兌](B6) |
| `accounts.reverse-unredeemed-prize`      | `accounts`    | 銀未兌的 [沖正](只限未領獎;扣款那一筆一起反向,不另要 `reverse-bank-transaction`)                                                                      |
| `accounts.close-period`                  | `accounts`    | 關帳分頁、[關帳]、[快照] + `lotteryPeriodCloses` / `lotteryPeriodCloseCheck` / `lotteryPeriodClose` / `closeLotteryPeriod`;關帳逾期提醒的預設收件人   |

收付按鈕(付款視窗、收付的沖正)的權限由單據登記的那一邊決定(`registerSettlementDocument` 的 `sides[].permission`),不是帳戶管理的權限。

**開通時建立的角色**(規格 3.3;配方 `apps/db-migrator/seeds/project/onboarding/role-grants/accounts.ts`):

| 角色     | 模組                                                               | 權限                                                                                                                                                                       |
| -------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 總部管理 | `accounts`、`accounts.view-page`、`accounts.customer-advance-page` | 各節點 `*`(含關帳、客戶代墊款、銀未兌)                                                                                                                                     |
| 店長     | `accounts`、`accounts.view-page`、`accounts.customer-advance-page` | `view-bank-accounts`、`view-cash`、`view-outstanding`;客戶代墊款三條(`view-customer-advances`、`edit-customer-advance-account`、`reverse-customer-advance`);銀未兌三條(B8) |
| 店員     | 不給                                                               | —                                                                                                                                                                          |

- 店長的銀行帳戶**只看**:列表與帳戶詳情(餘額、交易清單、篩選);新增 / 編輯帳戶、登記交易、沖正都不給,詳情頁的按鈕照 `abilities` 隱藏。帳戶詳情只給模組 `accounts.view-page`,不給 `accounts.view-page.*`(之後在詳情頁節點加的頁內權限不會自動給店長)。
- 店長看得到使用組織包含自己分店的帳戶;**共用帳戶的餘額與交易清單包含其他使用這個帳戶的分店的交易**(餘額 = 期初 + 全部交易;交易清單每列有歸屬分店)。

- 既有租戶由 migration `20261204120000_data_customer-advance-role-grants.js` 補上客戶代墊款的模組與權限(總部管理 = 詳情頁模組 + `*`;店長 = 詳情頁模組 + 三條;店員 = 店面的 `store.customer-cash`),只補綁了帳戶管理 / 店面的角色。
- 既有租戶由 migration `20261204140000_data_unredeemed-prize-role-grants.js` 補上銀未兌的三條權限給綁了帳戶管理的「店長」(B8;總部管理與租戶管理員副本已由 `accounts.*` 涵蓋)。
- 租戶管理員副本由 migration `20261205120000_data_tenant-admin-new-modules.js` 補上客戶代墊款帳戶詳情模組 + `accounts.customer-advance-page.*`(只補綁了帳戶管理的副本;專案 ADR-0001)。

正本:`packages/domain/src/project/lottery-accounts/keys.ts`

## 資料

三張模組資料表(`moduleKey = accounts`),欄位與索引的正本是 schema 檔(`apps/api/src/project/database/lottery-accounts/`)。

**`lottery_bank_accounts`**:`orgId`(建立時的當前組織)、`bankCode`(3 碼數字)、`branchName`、`accountNo`、`accountName`、`label`(戶名 + 帳號末 5 碼,api 算後存)、`openingBalance`、`openingDate`(時點)、`status`(`active` / `inactive`)、`note`;唯一 `(tenantId, bankCode, accountNo)`(未刪除的)。

- **使用組織 = 資料共用的 `shareOrgs`**(可共用、預設不共用、可編輯;ADR-0014):全部分店 = `[{ 最上層組織, 含下層 }]`。不另建關聯表。
- 餘額不存:期初 + 交易加總(收 +、支 −)。

**`lottery_bank_transactions`**(只新增):`accountId`、`occurredAt`、`type`、`direction`(`in` / `out`)、`amount`(正整數;單據送出時的自動記帳可以是 0)、`branchOrgId`、`refType` / `refId` / `refRevision`(單據)、`settlementSide`(收付記在哪一邊)、`reversalOf`(唯一:一筆只能被沖正一次)、`summary`、`handler`、`note`;登記人 / 時間 = 基礎欄位。

| 類型                                                                                                                              | 方向         |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `deposit` 存入、`redemption_income` 兌獎入帳、`purchase_income` 進貨收入、`transfer_income` 調貨收入、`wholesale_income` 批售收入 | 收           |
| `withdrawal` 提領、`license_rent` 牌租、`purchase_expense` 進貨支出、`transfer_expense` 調貨支出、`wholesale_expense` 批售支出    | 支           |
| `adjustment` 調整、`other` 其他(說明必填)                                                                                         | 使用者選     |
| 沖正(沿用原交易的類型,`reversalOf` 指向原交易)                                                                                    | 與原交易相反 |

**`lottery_cash_movements`**(只新增;寫入唯一入口 `CashLedgerService`):`orgId`(現金所在的分店)、`occurredAt`、`type`、`from` / `to`(`drawer` / `vault` / `bank` / `external`)、`reason`(出庫原因)、`cashPointId`、`shiftId`、`attributedShiftId`、`amount`、`refType` / `refId` / `refRevision`、`settlementSide`、`payee`、`note`、`reversalOf`(唯一)、`bankTransactionId`。

| 類型                                                       | 從 → 到                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `withdraw` 出庫(原因 `opening_float` / `change` / `other`) | 小金庫 → 抽屜                                                                                         |
| `deposit` 投庫                                             | 抽屜 → 小金庫                                                                                         |
| `bank_deposit` 存銀行                                      | 小金庫 → 銀行(連到銀行存入)                                                                           |
| `bank_withdraw` 銀行提領                                   | 銀行 → 小金庫(連到銀行提領)                                                                           |
| `transfer_out` / `transfer_in` 調貨支出 / 收入             | 抽屜或小金庫 ↔ 外部                                                                                   |
| `wholesale_out` / `wholesale_in` 批售支出 / 收入           | 抽屜或小金庫 ↔ 外部                                                                                   |
| `purchase_out` / `purchase_in` 進貨支出 / 收入             | 小金庫 ↔ 外部(進貨單扣款來源 = 小金庫、或 [付款] / [收到退款] 選現金;只能進貨分店的小金庫,2026-12-06) |
| `redemption_income` 兌獎入帳                               | 外部 → 小金庫(扣款來源 = 小金庫的進貨單有兌獎剩餘;不算待結清)                                         |
| `refund` 退貨退款                                          | 抽屜 → 外部                                                                                           |
| `correction_increase` / `correction_decrease` 現金更正     | 外部 ↔ 抽屜或小金庫                                                                                   |

**`lottery_settlement_marks`**(已完成單據的結清標記;待結清只掃還沒結清的,見「待結清款項與側欄數字」):`orgId`(= 單據的 `orgId`)、`refType`(單據的模組 key)、`refId`(單據)、`closedAsOf`(從這個時點起沒有待結清;null = 還要算)、`rev`(每次改回 null +1);唯一 `refId`、索引 `(tenantId, refType, closedAsOf)`。寫入只經 `SettlementMarks`,讀寫以單據的租戶為邊界。上線前完成的單據由 migration `20261028130000_data_settlement-marks-completed-documents` 補待確認的標記。

**`lottery_period_closes`**(關帳;只新增,repository 的修改 / 刪除一律拋 `AppendOnlyLedgerError`):`orgId`(租戶頂層)、`month`(`YYYY-MM`)、`periodStart` / `periodEnd`(租戶時區 1 日 00:00 至 下月 1 日 00:00,不含)、`closedAt`、`closedBy`、`note`、`snapshot`;唯一 `(tenantId, month)`。

| 快照                          | 內容                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshot.bankAccounts[]`     | 每個帳戶(期初日期在月底前的)的月底餘額 = 期初 + 月底前交易的收 − 支;名稱是關帳當下的快照,之後改帳號不回頭改                                                                                                                                                                                                                                                                                                                                                     |
| `snapshot.customerAdvances[]` | 客戶代墊款帳戶(月底前有交易的)的月底餘額(正 = 客戶欠店、負 = 店欠客戶;名稱是關帳當下的快照);關帳彈窗與 [快照] 只列不是 0 的                                                                                                                                                                                                                                                                                                                                     |
| `snapshot.stores[]`           | 每家有收銀點的分店:月底小金庫應有(`vaultExpected(…, before = periodEnd)`)、各收銀點抽屜(月底前最後一班在月底前結帳 → 它留給下一班的金額;月底還開著的跨月的班 → 金額不記、記那一班)、那個月開的班沒有被日結涵蓋計算的(只警告)、月底補點編號 `renumber`(`{ mode, required, done, lastRenumberAt }`:月底的盤點制度、當時是不是「必須」、該月最後一次日結前補點過沒有、上次補點編號核准;畫面「11/30 完成」/「未補點」/「未補點(估算)」/ 編號店「—」;張數店規格 5.7) |

**`lottery_customer_advance_accounts`**(客戶代墊款帳戶,一位客戶一個):`orgId`(歸屬分店,建立後不能改,C1)、`name`(客戶名稱 = 帳戶名;同一家店未刪除的不重複)、`phone`、`status`(`active` / `inactive`)、`note`。餘額不存。

**`lottery_customer_advance_transactions`**(只新增):`accountId`、`occurredAt`、`type`(`advance` 代墊 / `collect` 收回 / `payable` 應付客戶 / `payout` 支付客戶)、`amount`(正整數)、`source`(`checkout` 交班結帳 / `board` 看板)、`cashPointId`、`shiftId`、`checkoutId`、`cashMovementId`(看板的收回 / 支付寫的那筆現金流水)、`reversalOf`(唯一)、`postCloseOf`(交班後沖正記在哪一班,C3)、`note`。

- 餘額 = 客戶欠店為正:代墊 +、收回 −、應付客戶 −、支付客戶 +;沖正正負相反(`customerAdvanceEffectOf`)。正 = 客戶欠店、負 = 店欠客戶、0 = 結清。
- 現金流水多兩種:`customer_advance_collect` 客戶代墊款收回(外部 → 抽屜)、`customer_payout` 支付客戶運動彩金(抽屜 → 外部);`payee` = 客戶名稱。
- 關帳快照多 `snapshot.customerAdvances[]`(每個月底前有交易的帳戶:`accountId`、`orgId`、`name`、月底餘額;L-1 / C4);舊快照讀成空陣列。

**`lottery_unredeemed_prizes`**(銀未兌;不刪除,repository 擋刪除):`orgId`(分店)、`occurredAt`(日期 = 租戶時區當天 00:00)、`photoPath`(上傳用途 `UNREDEEMED_PRIZE_PHOTO`)、`prizeAmount`、`incomeTax` / `stampTax` / `payoutAmount`(實際的,可改)、`systemIncomeTax` / `systemStampTax` / `systemPayoutAmount`(系統算的,B5)、`gameCode` / `bookNo` / `ticketNo` / `ticketLabel`(選填的刮刮樂)、`isOwnStore`(登記當下那家分店持有這張;false = 外店,沒填編號 null)、`debitAccountId` / `debitAmount` / `debitTransactionId`(選填的扣款;扣款金額 ≤ 給客戶金額,舊資料 null 讀成給客戶金額)、`status`(`unclaimed` / `claimed` / `reversed`)、`claimedAt` / `claimAmount` / `claimAccountId` / `claimTransactionId`、`reversedAt` / `reversedBy` / `reverseReason`、`note`、`version`。

- 銀行交易類型多一種 `unredeemed_prize` 銀未兌(支,固定方向;`MANUAL_BANK_TRANSACTION_TYPES` 不含它,[登記交易] 選不到),`refType = unredeemed-prize`、`refId` = 那筆銀未兌。[已領獎] 的入帳是 `redemption_income` 兌獎入帳(同樣 `refType = unredeemed-prize`)。
- 票號鎖 `lottery_ticket_locks`(店面兌獎與銀未兌共用,B7 / M-3)見 `store.md`「兌獎」。
- 關帳快照多 `snapshot.unredeemedPrizes`(`{ count, amount }`:月底未領獎的筆數與給客戶金額合計;舊快照讀成 `{0, 0}`,B9)。

正本:`apps/api/src/project/database/lottery-accounts/*.schema.ts`、`packages/domain/src/project/lottery-accounts/{bank,cash,period-close,customer-advance,unredeemed-prize}.ts`

## 規則

### 客戶代墊款(專案規格 10.5)

- **帳戶歸屬一家分店**(C1):分店看自己的、總部看可見範圍內全部;交班結帳與看板的帳戶選單只列**那一班分店**使用中的帳戶(`lotteryCustomerAdvanceAccountOptions(orgId)`,要 `store.checkout`、`store.customer-cash` 或 `view-customer-advances` 其中一條)。別家店或停用的帳戶 → `CUSTOMER_ADVANCE_ACCOUNT_NOT_USABLE`。
- **交易從哪裡來**:代墊、應付客戶 = 交班結帳第 ③ 步的列,**結帳確認申請核准時**記帳(交易時間 = 送出時間,X6);收回、支付客戶 = 看板 [客戶代墊款 ▾],寫現金流水與客戶交易在同一個交易。**帳戶管理只能沖正**(C2),不登記交易。
- **支付上限**(M-2):支付金額 ≤ 店欠這位客戶的錢(`customerPayoutLimitOf` = max(0, −餘額))→ 超過 `CUSTOMER_PAYOUT_EXCEEDS_PAYABLE`;再 ≤ 抽屜目前的應有 → 超過 `AMOUNT_EXCEEDS_DRAWER`(電腦型、運彩的錢交班後才算進應有,X5)。已知:兩個不同的班同時支付同一位客戶時,上限檢查沒有互鎖(機率低,超付會讓餘額變正,可沖正)。
- **沖正**(C2 / C3):`reason` 必填(最多 200 字);原交易有現金流水 → 同一個交易沖那筆流水(`CashLedgerService.reverseCashMovement`)。原交易的班**已交班**(`closedAt` 有值)→ 沖正的客戶交易與現金流水都記 `postCloseOf` = 那一班,報表列在「關帳後更正 · 客戶代墊款」;交班結帳來的(沒有現金流水)只出現在報表的關帳後更正,不進即時現金帳與那一班的應有。
- 刪除:沒有交易才能刪(`CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS`),有交易只能停用。

### 銀未兌(客戶回饋 2026-12 B5–B9;M-3)

- **稅額**(B5):超過 5,000 才扣;所得稅 20%、印花稅 0.4% **各自**四捨五入到元;給客戶金額 = 中獎金額 − 兩項稅額(`unredeemedPrizeAmountsOf`)。實際值可改(給客戶金額 1 ~ 中獎金額、稅額 ≥ 0),系統值另存。
- **登記**:分店在可見範圍內(看不到 → `VALIDATION_FAILED`,欄位 `orgId`);日期不能在已關帳的月份(`PERIOD_CLOSED`,欄位 `occurredAt`);照片必填且要是 `UNREDEEMED_PRIZE_PHOTO` 的路徑(`UNREDEEMED_PRIZE_PHOTO_INVALID`);刮刮樂編號選填,解析同店面兌獎(`TICKET_CODE_INVALID` / `TICKET_CODE_NEEDS_BACK`),同一張在租戶已被兌獎或登記 → `TICKET_ALREADY_REDEEMED`;扣款帳戶選填,要使用中且使用組織含那家分店(與付款同一判準);扣款金額(`debitAmount`,使用者 2026-12-04 定)缺席 = 給客戶金額,給了要是 1 ~ 給客戶金額的整數,沒選扣款帳戶卻給了也擋(`VALIDATION_FAILED`,欄位 `debitAmount`),剩下的是店外帶來的現金、不記帳。一個交易內寫票號鎖、銀行「銀未兌」支出(金額 = 扣款金額,摘要「銀未兌 <刮刮樂>」)、銀未兌與稽核。刮刮樂編號以租戶為邊界、釘登記分店查庫存(登記的人不一定看得到庫存):正面編號找唯一的遊戲、對到那家店持有的張 → `isOwnStore`。
- **[已領獎]**:只限未領獎;領獎日期不能在已關帳月份;入帳金額預設 = 中獎金額 − 實際稅額(`unredeemedPrizeClaimDefaultOf`);記一筆「兌獎入帳」,狀態改已領獎。
- **沖正銀未兌**:只限未領獎(已領獎 → `UNREDEEMED_PRIZE_NOT_UNCLAIMED`);原因必填;狀態改已沖正、放開票號鎖、有扣款的那一筆一起沖正(反向的是實際扣款金額)。只要 `reverse-unredeemed-prize`。
- **銀行端沖正的連動**(`UnredeemedPrizeLinks.onBankReversal`):沖正 [已領獎] 的入帳 → 回到未領獎;沖正登記的扣款 → 未領獎時整筆改已沖正(放開鎖),已領獎時擋下(`UNREDEEMED_PRIZE_CLAIMED`,要先沖正入帳)。
- **期末未領獎**(報表、關帳快照):依日期重算 —— 登記在期末前、沒在期末前沖正,而且期末那一刻沒有有效的兌獎入帳(入帳之後被沖正的算回未領獎)。登記、沖正、期末未領獎的金額是給客戶金額(扣款金額改小也不變);已領獎是入帳金額(扣掉期間內被沖正的)。

### 可見範圍

- 帳戶:可見範圍 + 共用(使用組織)。總部(可見範圍含下層)看全部;分店看使用組織包含自己的。看不到的帳戶列表、單筆、交易清單一律 `NOT_FOUND`。
- 修改 / 刪除只對歸屬組織在可見範圍內的帳戶(共用進來的只能看,`abilities` 全 false)。
- 交易:看得到帳戶就看得到它的全部交易(交易可能是別家分店登記的),以租戶邊界讀(`TENANT_BOUNDARY_CONTEXT_CALLERS` 用途「反查」)。
- 現金流水:照可見範圍(分店的現金)。

### 帳戶的修改、刪除、停用

- 銀行代碼、帳號、戶名、分行、狀態、備註、使用組織隨時可改(交易用帳戶 id 指向帳戶;寫稽核)。
- **有交易之後期初餘額、期初日期鎖定**(`BANK_ACCOUNT_HAS_TRANSACTIONS`);「有沒有交易」以租戶邊界出口 `existsInTenant` 問(`TENANT_BOUNDARY_CALLERS`)。
- **沒有任何交易才能刪除**(軟刪除);有交易只能停用。停用的帳戶不能登記交易、付款時選不到。例外是**已送出單據的系統寫入**(`BankTransactionsService.write` 的 `allowInactiveAccount`;例:日結核准完成時寫存入):帳戶在單據送出時已驗過,之後被停用只是不能再被選用,不影響已送出的單(使用者 10/10 進貨單定案)。
- 餘額負數只警告(畫面警示色)。

### 交易

- 方向照類型;調整 / 其他要選方向且說明必填;進貨、調貨與批售歸屬分店必填。
- 進貨收入 / 調貨收入 / 批售收入:單據必填,只收有待退或待收的單據(那一邊 [收到退款] / [收款] 的先填 > 0),交易記在那一邊(`settlementSide`)。兌獎入帳:單據選填、不算進任何單據淨額。
- **沖正**:寫一筆同類型、方向相反、同金額的交易(`reversalOf`),原交易不改;已被沖正或本身是沖正 → `ALREADY_REVERSED`;兩人同時沖正由唯一索引擋下後到的。
- **沖正的權限**:沒掛單據的手動交易只要 `reverse-bank-transaction`;**掛在單據上的交易**(`refType` / `settlementSide` 有值)另要**那一邊的收付權限**、看得到那一邊(與單據結算區的「沖正收付」同一判準,`settlement/settlement-side-access.ts`),沒有 → `FORBIDDEN`。交易清單的 `abilities.canReverse` 依同一判準(只看登記的權限,不讀單據)。現金流水沒有獨立的沖正入口(收付的現金只能從單據結算區沖正,已檢查那一邊;沖正「存入」連動的存銀行流水跟著那筆交易)。
- **提領的現金去向**(規格 10.1,使用者 11/08 定案):`recordLotteryBankTransaction` 的 `vaultOrgId` 選填、只有 `withdrawal` 能給(其他類型給了 → `VALIDATION_FAILED`,欄位 `vaultOrgId`)。分店要在帳戶的使用組織裡(歸屬組織本身、共用給的組織,或共用給含下層時它底下的組織;最上層組織本身不算),不在 → `BANK_ACCOUNT_NOT_USABLE`(欄位 `vaultOrgId`)。選了 → 同一個交易寫銀行「提領」(歸屬分店 = 那家店;另給了不同的 `branchOrgId` → `VALIDATION_FAILED`,欄位 `branchOrgId`)+ 現金流水 `bank_withdraw`(銀行 → 小金庫,`bankTransactionId` 相連,備註沿用交易的備註 / 摘要;租戶邊界寫入,用途「例外寫入」)+ 稽核帶 `cashMovementId`,寫完通知那家店的看板。沒選 = 從帳戶提領現金,只扣銀行。選單由 `lotteryBankAccountVaultStores(accountId)` 列(同一個判準,依名稱排序)。
- **沖正標原交易日期**:交易清單的沖正那一筆回 `reversalOfAt`(原交易的發生時間,以租戶邊界讀),畫面顯示「沖正 · 原交易 9/28」(沖正沒有班)。
- 沖正時連結的流水(`bankTransactionId`;存入 → 「存銀行」、提領 → 「銀行提領」)自動寫一筆反向(租戶邊界,用途「例外寫入」)。
- 沖正「提領」而它連到「銀行提領」= 從小金庫扣回:交易外先建好那家店的小金庫守門文件,交易內 `StoreVaultGuard.assertCovers`(小金庫應有 − 審核中日結的存入 ≥ 金額),不夠 → `AMOUNT_EXCEEDS_VAULT`(欄位 `id`);和出庫、存銀行、收付付現同一個守門文件序列化。

### 即時現金帳

- **流水一律在交易內寫**(比照 `BaseRepository.createMany`):`recordCashMovement` / `reverseCashMovement` 收 `withTransaction` 給的 session,缺席(`undefined`)= 用進行中的交易(不收 `null`,同 `createMany`);不在交易內 → `CashLedgerOutsideTransactionError`。流水與同一個動作的稽核、單據寫入一起成功、一起回復(稽核寫入失敗 → 流水回復,有測試)。
- 小金庫應有 = `vaultBaseline(orgId)` 的清點金額 + 之後流水對小金庫的加總;**只由流水算**,沒有可被改寫的數字欄位(帳本 repository 的修改 / 刪除方法一律拋 `AppendOnlyLedgerError`)。
- 起算點由日結功能以 `registerVaultBaselineProvider` 登記;登記前一律從 0 起算。
- **跨班更正的標示**(規格 6.12、10.4;使用者 10/08 定案「前期更正,屬於 X 班」):流水的 `correctionOfShift` = 這筆更正屬於哪一班的顯示名稱 —— 現金更正看歸屬班次(和發生班次不同時)、事後更正看 `postCloseOf` 指向的班;一般流水是 null。畫面在類型後面加「(前期更正,屬於 店內櫃台 · 李小華 10/15 13:00)」。不另存欄位,讀取時由班次的 `label` 帶出。
- 抽屜應有由店面(收銀班次)計算:本模組提供 `sumShiftMovements(operator, shiftId)`(流入抽屜 − 流出抽屜);即時現金帳的抽屜卡片讀店面登記的 `openDrawersOf`(`cash/open-shift.ts`;正本 `docs/modules/project/store.md`「抽屜應有」)。

### 收付機制

- 單據以 `registerSettlementDocument({ moduleKey, label, kind, payable(submission), sides })` 登記(`apps/api/src/project/lottery/settlement/settlement-registry.ts`);`sides[]`:`side`、`label`(總部 / 收貨店 / 出貨店)、`role`(`payer` 付款方 / `payee` 收款方)、`permission`、`methods`(`bank` / `cash`)、`defaultAmount(button, state)`、選填 `branchOf`。
- `payable(submission)` 可以是非同步(調貨單要讀點收紀錄);回的 `received`(選填)是付款方先填值的基準,和應付不同時才給,進 `SettlementState.received`(調貨單:已點收的批購金額)。要讀資料庫的登記另給 `payables(items)`(`items` = `{ submission, asOf? }[]`,同一張可以在不同時點各算一次;一批一次讀,順序同 `items`):待結清、列表、報表一次算很多張、很多個期末時用它(TX-07;調貨單一批讀一次點收紀錄,再依各項的時點過濾)。
- **參與狀態依單據區分**:選填 `participatingStatuses(submission)`(批售單依收款方式:`auto_bank` 只有 `completed`、`collect_first` = `SETTLEMENT_LIVE_STATUSES`;規格 21.6)。狀態不在裡面 = 這張不參與(等同 `payable` 回 null):`lotterySettlement` / 記帳 → `SETTLEMENT_UNKNOWN`、不列待結清與單據候選、不能自動記帳。沒給 = 全部由 `payable` 判斷(進貨單、調貨單)。判斷只在 `SettlementLedger` 與 `recordAutomatic`,resolver 不另擋。批售單被退回 / 撤回後還沒重送的,照上一次送出的收款方式(`effectivePaymentModeOf`;見 [purchasing.md](purchasing.md)「批售單」)。算某個時點的待結清時用那個時點的值與狀態:流程在那之後才結束的(含之後作廢 / 駁回的)當時是審核中。
- **只有收款方一邊的單據**(批售單出貨店;付款的買方不在系統上):`sides` 只登記一筆 `role: "payee"`,先填用 `solePayeeDefaultAmount`([收款] = 單據金額 − 已收淨額、[退款] = 已收淨額 − 單據金額,最少 0);待結清 `to_receive` 待收 / `to_refund` 待退;`pendingPayee` 固定 0。
- `kind` 決定寫哪一組類型:`bankTypeOf`(銀行)、`cashTypeOf`(現金流水;進貨單 = null,不收付現金)。批售單的銀行摘要是「批售單 W-0001 · 客戶店名」,退款再加「退款」。
- 選填 `sideBranchPaths`(**依分店操作的單據**:調貨單兩邊店、批售單出貨店):各邊分店的組織欄位路徑(例 `values.to_branch.id`;調貨單的出貨店、收貨店)。有宣告 = 記帳 / 沖正 / 帳戶選項要**那一邊的分店**在讀者的可見範圍內;沒宣告 = 單據本身要在讀者的可見範圍內(`canSettle`、`canReverse` 同),寫入不放大。結算區塊與待結清款項的**讀取**一律走一般讀取:單據歸屬看不到、但受管表單的依欄位共用指到讀者可見範圍內的組織(進貨單的進貨分店、調貨單的出貨店 / 收貨店;底座 `docs/modules/forms.md`「依欄位共用」)時照樣讀得到,只是不能按。
- 每一邊兩顆按鈕:`out`(付款 / 退款)、`in`(收到退款 / 收款);先填的金額 ≤ 0 的那一顆停用(`SETTLEMENT_NOTHING_DUE`)。帳一律以實際填的金額為準。預設值的算法在 `@repo/domain/project/lottery-accounts` 的 `payerDefaultAmount` / `payeeDefaultAmount`(規格 9 的驗算表都有測試)。
- 已付淨額 = 支出 − 收入;已收淨額 = 收入 − 支出;可以分次。沖正以反方向計入。
- 淨額只算 `settlementSide` 有值的交易 / 流水。**兌獎入帳**(`redemption_income`)可以掛單據(`refType` / `refId` / `refRevision`),但 `settlementSide` 一律是 null:不算進任何一邊的淨額、不出現在收付歷程;`bankTypeOf` 只會回進貨 / 調貨 / 批售的支出與收入,不會回兌獎入帳(有測試)。
- **沖正收付**(`reverseSettlement`):要看得到單據、有那一邊的權限,且**這一邊的記帳分店在操作者的可見範圍內**(現金 = 流水的分店;銀行 = 歸屬分店,沒有時看登記的組織),銀行另要求看得到那個帳戶;不符合一律 `NOT_FOUND`。現金沖正以操作者自己的上下文寫。同一筆同時沖正只有一個成功(唯一索引,有併發測試)。
- **自動記帳**(`SettlementService.recordAutomatic(session, { operator, moduleKey, submission, side, button, accountId, amount })`):給單據在交易內記帳用(例:進貨單送出時記第一筆「進貨支出」、批售單從帳戶入帳核准完成時記「批售收入」;有 `participatingStatuses` 的單據 `submission.status` 要給參與的狀態,批售單 = `completed`)。不檢查按鈕權限、不看先填的金額;**金額 0 照記**(進貨單應付 0 也留一筆,淨額不受影響;人工登記仍要正數),負數或不是整數不記(回 null);沿用呼叫端的交易,不在交易內拋 `CashLedgerOutsideTransactionError`;帳戶仍要使用中、使用組織包含這一邊的分店(帳戶以單據的租戶為邊界讀)。
- 銀行:帳戶要使用中、使用組織包含這一邊的分店(`BANK_ACCOUNT_NOT_USABLE`)。現金(調貨、批售;批售收款進小金庫或抽屜、退款從小金庫或抽屜出):經手人 / 收款人必填;來源小金庫(**付款 / 退款**時金額不能超過小金庫應有扣掉審核中日結的存入,`AMOUNT_EXCEEDS_VAULT`,欄位 `amount`;與出庫同一個 `StoreVaultGuard`,同一家店同時動小金庫在同一個守門文件上序列化;剛好等於可以;沖正一筆錢進小金庫的收付也一樣檢查,欄位 `id`),或收銀點抽屜(要有開著的班,`NO_OPEN_SHIFT`;要是這一邊分店的收銀點,`CASH_POINT_NOT_AT_BRANCH`;店面以 `registerOpenShiftResolver` 登記;付款視窗的抽屜選項 = 這一邊的 `cashDrawers`,店面以 `registerOpenDrawersLister` 登記)。
- 作廢 / 駁回前每一邊淨額都要是 0:單據在自己的 `registerFormLifecycle` 掛 `settlementClearedGuard`(`beforeVoid` / `beforeReject`,`inject: [SettlementLedger]`),擋下時 `FORBIDDEN` + `reason = SETTLEMENT_NOT_CLEARED`。
- 參與收付的提交狀態:`reviewing` / `returned` / `withdrawn` / `completed`(草稿、作廢、駁回不算);登記了 `participatingStatuses` 的依單據再縮小。

### 待結清款項與側欄數字

- 一張單據的一邊一列(付款方:待付 / 待退;收款方:待收 / 待退),依操作者的可見範圍讀單據;收付以租戶邊界讀(另一邊可能是別家分店記的)。
- **只掃還沒結清的**(已完成的單據會一直累積;使用者 10/28 定案):還沒完成的有效單據(審核中 / 退回 / 撤回)照狀態全部算;已完成的只算**結清標記**(`lottery_settlement_marks`)還在待確認的。
  - 單據完成(事後動作 `completed` 掛 `settlementMarkCompleted`,進貨單、調貨單、批售單)→ 建一筆待確認的標記;不走流程時修改已完成的單據(守門 `beforeEditCompleted` 掛 `settlementMarkReopenGuard`,不擋)→ 改回待確認;之後這張單每寫一筆收付(銀行交易 / 現金流水,含沖正;`BankTransactionsService.write` / `reverseRecord`、`CashLedgerService` 兩個寫入口,同一個交易)→ 標記改回待確認、`rev + 1`
  - 讀待結清時,算完沒有待結清的(或已不是有效單據的)寫上 `closedAsOf` = 算的當下,之後不再讀;寫入帶 `rev` 條件,算的途中有新收付就不寫,下次再算。最後一筆收付的發生時間晚於當下(未來日期)的先不寫
  - **某個時點的待結清**(輸出報表營運報表區塊 7「期末時」,`outstandingAt`):已完成的只算 `closedAsOf` 為 null 或不早於那個時點的(早於那個時點 = 那時以前的收付、點收、修訂都已算進去,而且當時就沒有待結清)
- 讀取的指令數與張數、時點數無關(TX-07):應付一批算(`payables`,一項 = 單據 + 時點)、收付每個租戶讀一次、標記一次讀 / 一次寫;好幾個時點(營運報表各店的期末不同)用 `outstandingAtMany` 一次算。
- 側欄數字 = 待結清的列數;沒有 `view-outstanding` = 0。收付寫入後對操作者送 `badge:accounts`。

### 關帳

- **範圍是整個租戶**,一個月一筆;**依序關帳**(下一個要關的 = 最後一個已關帳月份的下一個;沒關過 = 起始月份,即租戶頂層建立的月份);**只能關已結束的月份**;**永遠關到該月最後一刻**(期間 = 租戶時區 1 日 00:00 至 下月 1 日 00:00,與按下的時間無關;10/31 23:59:59.999 的紀錄算 10 月)。月份規則正本 `@repo/domain/project/lottery-accounts` 的 `period-close.ts`(日期一律經 `form/temporal`)。
- **擋**(`VALIDATION_FAILED` + reason):那個月(含更早)開的班還沒送出交班結帳;下表三種單據**審核中或已退回待更正**,且判斷時間落在那個月。

| 擋的單據     | 用哪個時間判斷屬於哪個月                                                            |
| ------------ | ----------------------------------------------------------------------------------- |
| 撤銷售出申請 | 退款 = 是:退款班次的開班時間(退款 = 否不擋)                                         |
| 現金更正單   | 位置是某一班:那一班的開班時間;位置是小金庫:申請的送出時間(`submittedAt`,不新增欄位) |
| 結帳確認申請 | 交班:那一班(開班至送出交班結帳)與該月重疊;日結:涵蓋計算期間與該月重疊               |

- 盤點確認申請、進貨單、調貨單、批售單、叫貨單、支援需求單、補打卡申請,以及銷售、兌獎、投庫、出庫、存銀行**不擋**:它們的帳不是在核准時寫回過去的時間(規格 10.4 的「判斷原則」;批售單收款一按就生效、出貨在核准那一刻寫入,規格 21.6)。
- **只警告**:那個月開的班沒有被日結涵蓋計算(這家店最近一張日結的涵蓋計算期間終點 < 班送出交班結帳的時間;與店面「第一班的判斷」同一個定義),列在檢查清單並記入快照。
- **第四項「張數店月底補點編號」**(張數店規格第 10 節、16.8 CL1;Figma AC-07-2a~c):只列那個月底是張數或轉換中的店(月底的制度由分店那一筆的歷程 `countModeAtOf` 判斷)。該月最後一次日結(那家店日結的送出時間)前送出、而且已核准的補點編號 → 通過;沒有 → 設「張數店補點編號 = 必須」的店**擋**(畫面 ✕ 並附 [到刮刮樂設定] 帶入那家店;`closeLotteryPeriod` 回 `RENUMBER_REQUIRED`)、「只提醒」的店**只警告**。「必須」看現在的設定:總部到刮刮樂設定改成只提醒(留稽核)後重新檢查就能關。晚補(最後一次日結之後)不算,不做「上月補點編號」。讀取一次讀完(`StoreCountModeService.storesOf`:組織樹、設定、分店那一筆各 1;補點編號盤點單 1;各店最後一次日結 1 次 aggregate)。
- [關帳] 要輸入相同的月份確認;建立關帳紀錄與稽核在同一個交易。兩人同時關同一個月由唯一索引 `(tenantId, month)` 擋下後到的(`PERIOD_ALREADY_CLOSED`)。
- **已知的低機率競態**:檢查清單(沒結帳的班、審核中的單據)與建立關帳紀錄不在同一個交易裡互鎖;檢查通過到寫入之間剛好有人開班、送出單據,關帳照樣成立。之後那筆紀錄若選到已關帳月份會被 `PeriodLock` 擋下(退款班次、現金更正位置、開班選的排班);其他紀錄照「前期更正」歸類。發生機率低(要在按下 [關帳] 的同一瞬間),目前不另加鎖。
- **不能重新開帳**(規格第 15 章「已決定不做」):關帳後沒有修改、刪除、重新開帳的端點。理由:上個月的錯誤一律**用原本的功能在現在更正**(銀行 [沖正] + [登記交易]、現金更正單、撤銷售出申請、尋回、報廢),紀錄只要指向已關帳月份(沖正的原交易、歸屬班次、撤銷的原售出),報表自動歸「前期更正」;重新開帳會讓已經交出去的月報數字改變、快照失去意義,而且更正的痕跡會消失。
- **不能選已關帳月份**(`PeriodLock`,唯一的判斷):時點 < 最後一個已關帳月份的 `periodEnd` = 已關帳。只檢查使用者自己選時間的欄位:撤銷售出申請的退款班次、現金更正單的位置(某一班,以開班時間)、開班 / 改對應排班選的排班(以開始時間)。歸屬班次可以選已關帳月份的班(只做歸屬)。
- **關帳逾期**(B14;規格 3.4、3.5):每月第 N 天的寄送時間(預設第 3 天 09:00,租戶時區;通知設定頁可調,「每月第 N 天」那個月沒有這一天用月底)檢查上個月沒關帳 → 負責人提醒「關帳逾期」(組織範圍 = 租戶,預設收件人 = 持有 `accounts.close-period`;參數 `period` = 上個月)。上個月租戶還沒開始使用不寄;同一個時點只寄一次。連結到關帳分頁(`/accounts?tab=close`,`lottery-notifications.md`「連結」)。排程工作 `lottery.period-close-overdue`(每 15 分鐘)。

正本:`apps/api/src/project/lottery/accounts/`、`apps/api/src/project/lottery/cash/`、`apps/api/src/project/lottery/settlement/`、`apps/api/src/project/lottery/period-close/`

## api 介面

### GraphQL

| 端點                                                                          | 守門                                                                | 說明                                                                                                                                                                |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lotteryBankAccounts(input)`                                                  | `view-bank-accounts`                                                | `status` 缺席 = 全部                                                                                                                                                |
| `lotteryBankAccount(id)`                                                      | `view-bank-accounts`                                                | 看不到 → `NOT_FOUND`                                                                                                                                                |
| `lotteryBankTransactions(input)`                                              | `view-bank-accounts`                                                | `from` / `to`(時點,`to` 不含)缺席 = 不限;`type` 缺席 = 全部;新的在前;`balanceAfter` 依時間累加;`totalIn` / `totalOut` = 期間合計                                    |
| `createLotteryBankAccount(input)`                                             | `create-bank-account`                                               | `branchName` / `note` 缺席或 null = 不填;`shareOrgs` 缺席 = 不共用                                                                                                  |
| `updateLotteryBankAccount(input)`                                             | `edit-bank-account`                                                 | 缺席 = 不動;`branchName` / `note` 送 null = 清空;其他送 null 視同缺席;`shareOrgs` 整份替換                                                                          |
| `deleteLotteryBankAccount(id)`                                                | `edit-bank-account`                                                 | 有交易 → `BANK_ACCOUNT_HAS_TRANSACTIONS`                                                                                                                            |
| `recordLotteryBankTransaction(input)`                                         | `record-bank-transaction`                                           | `direction` 只有調整 / 其他看;`refType` + `refId` 見「交易」                                                                                                        |
| `reverseLotteryBankTransaction(input)`                                        | `reverse-bank-transaction`                                          | `reason` 必填                                                                                                                                                       |
| `lotteryCashLedger(input)`                                                    | `view-cash`                                                         | `orgId` 必填(可見範圍內);最多 500 筆;`vault` = 小金庫應有與起算點                                                                                                   |
| `lotteryCashMovement(id)`                                                     | `view-cash`                                                         | 58mm 流水類單據 QR(`?movementId=`)用                                                                                                                                |
| `lotterySettlement(moduleKey, refId)`                                         | 看得到單據                                                          | `SettlementPanel` 的資料:金額、各邊合計與按鈕先填、收付歷程;現金紀錄帶 `cashPlace` 與抽屜的收銀點(`cashPointName` / `cashPointPrinterId`)                           |
| `lotterySettlementAccounts(moduleKey, refId, side)`                           | 看得到單據 + 那一邊的權限                                           | 付款視窗的帳戶選項(使用中、使用組織包含這一邊的分店)                                                                                                                |
| `lotteryOutstandingSettlements`                                               | `view-outstanding`                                                  | 待結清款項;`canSettle` = 有那一邊的權限                                                                                                                             |
| `lotterySettlementCandidates(input)`                                          | `record-bank-transaction`                                           | `type` = `purchase_income` / `transfer_income` / `wholesale_income`:有待退或待收的單據                                                                              |
| `recordLotterySettlement(input)`                                              | 那一邊的 `permission`                                               | 見「收付機制」                                                                                                                                                      |
| `reverseLotterySettlement(input)`                                             | 那一邊的 `permission`                                               | `method` = 那一筆是 `bank` 或 `cash`;`reason` 必填                                                                                                                  |
| `lotteryPeriodCloses`                                                         | `close-period`                                                      | 月份列表(新的在前):起始月份(租戶頂層建立的月份)到本月;`status` = `current` 進行中 / `open` 未關帳 / `closed` 已關帳;`canClose` 只在下一個要關的月份;`closableMonth` |
| `lotteryPeriodCloseCheck(month)`                                              | `close-period`                                                      | 關帳彈窗:`openShifts`、`pendingDocuments`(擋)、`snapshot`(含沒被日結涵蓋計算的班:只警告)、`renumberStores`(第四項:`pass` / `blocked` / `warning`)、`canClose`       |
| `lotteryPeriodClose(month)`                                                   | `close-period`                                                      | 已關帳月份的快照;沒關 → `NOT_FOUND`                                                                                                                                 |
| `lotteryCustomerAdvanceAccounts(input)` / `lotteryCustomerAdvanceAccount(id)` | `view-customer-advances`                                            | 餘額、最近一筆、`hasTransactions`、`abilities`                                                                                                                      |
| `lotteryCustomerAdvanceAccountOptions(orgId)`                                 | `store.checkout` / `store.customer-cash` / `view-customer-advances` | 那家店使用中的帳戶與目前餘額(交班第 ③ 步、看板)                                                                                                                     |
| `lotteryCustomerAdvanceTransactions(input)`                                   | `view-customer-advances`                                            | `from` / `to` / `type`;新的在前,`balanceAfter` 依時間累加,`increase` / `decrease` = 期間合計                                                                        |
| `create` / `update` / `deleteLotteryCustomerAdvanceAccount`                   | `edit-customer-advance-account`                                     | 分店建立後不能改;`phone` / `note` 送空 = 清空                                                                                                                       |
| `reverseLotteryCustomerAdvance(input)`                                        | `reverse-customer-advance`                                          | 見「客戶代墊款」沖正                                                                                                                                                |
| `lotteryUnredeemedPrizes(input)` / `lotteryUnredeemedPrize(id)`               | `view-unredeemed-prizes`                                            | `orgId` / `status` / `from` / `to` 篩選;`unclaimedCount` / `unclaimedPayout`;單筆回 `photoUrl`(簽名網址)                                                            |
| `lotteryUnredeemedPrizeAccounts(orgId)`                                       | `record-unredeemed-prize`                                           | 那家分店能用的使用中帳戶(登記扣款、[已領獎] 入帳)                                                                                                                   |
| `record` / `claimLotteryUnredeemedPrize(input)`                               | `record-unredeemed-prize`                                           | 見「銀未兌」                                                                                                                                                        |
| `reverseLotteryUnredeemedPrize(input)`                                        | `reverse-unredeemed-prize`                                          | 只限未領獎;`reason` 必填                                                                                                                                            |
| `closeLotteryPeriod(input)`                                                   | `close-period`                                                      | `month` + `confirmMonth`(要相同)+ `note`(選填);擋下見「錯誤碼」                                                                                                     |

### lookup 來源 `lottery_bank_account`

欄位 `label`(戶名 + 帳號末 5 碼,顯示欄)、`accountName`、`bankCode`、`branchName`;可篩 `status`、`usableBy`。「只列使用中」由使用它的表單帶固定條件 `filter: { status: "active" }`;依單據的分店篩用 `filter: { usableBy: { var: <分店欄位> } }`(`sharedToFilter`,只列使用組織包含那家分店的)。

### 給其他模組的介面

| 介面                                                                                            | 給誰                                                                                             |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `CashLedgerService.recordCashMovement(session, input)` / `reverseCashMovement(session, id, by)` | 店面、調貨、退貨退款、現金更正(現金流水寫入的唯一入口)                                           |
| `CashLedgerService.vaultExpected` / `vaultBaseline` / `sumShiftMovements`                       | 店面、日結                                                                                       |
| `registerVaultBaselineProvider(provider)`                                                       | 日結(小金庫起算點)                                                                               |
| `registerOpenShiftResolver(resolver)`                                                           | 店面(收銀點開著的班)                                                                             |
| `registerOpenDrawersLister(lister)`                                                             | 店面(分店開著班的抽屜與應有:即時現金帳的抽屜卡片、付款視窗的抽屜選項)                            |
| `registerSettlementDocument(registration)`                                                      | 進貨單、調貨單                                                                                   |
| `SettlementService.recordAutomatic(session, input)`                                             | 進貨單送出時的第一筆(交易內)                                                                     |
| `settlementClearedGuard`                                                                        | 進貨單、調貨單的 lifecycle                                                                       |
| `PeriodLock.assertPeriodOpen(tenantId, at, field)` / `closedPeriodOf(tenantId, at)`             | 店面:開班 / 改對應排班選的排班(拋錯)、撤銷售出申請的退款班次與現金更正單的位置(掛接點守門回擋下) |
| `PeriodLock.lastClosed(tenantId)`                                                               | 報表(指向已關帳月份的紀錄歸「前期更正」)                                                         |

`CustomerAdvanceLedger`(`record` / `recordReversal` / `balancesOf` / `mustFindUsable`)給交班結帳(核准時記代墊 / 應付客戶)、店面(看板收回 / 支付)、關帳快照。

`UnredeemedPrizeBalances`(`unclaimedAt` / `periodOf`)給關帳快照與營運報表的「6c 銀未兌」。

`LotteryAccountsModule` 匯出 `UnredeemedPrizeBalances`、`CashLedgerService`、`SettlementLedger`、`SettlementService`、`BankTransactionsService`、`PeriodLock`、`AccountsAccess`。關帳的檢查清單、快照與提醒要讀店面的班與結帳單,另成 `LotteryPeriodCloseModule`(`apps/api/src/project/lottery/period-close/`;帳戶管理不依賴店面)。

正本:`packages/graphql/src/documents/project/lottery/accounts.graphql`、`apps/api/src/project/lottery/accounts/accounts.module.ts`

## admin 頁面

- `AccountsPage`:六個分頁 + 銀行帳戶分頁右上的 [+ 新增帳戶](`BankAccountDialog`)、客戶代墊款的 [+ 新增客戶帳戶]、銀未兌的 [+ 登記銀未兌]。網址狀態:`tab`、`cash`(即時現金帳的分店、日期、類型、收銀點)、`movementId`、`prizes`、`prize`、`register`。
- `BankAccountsTab`:點列進詳情(綁了詳情頁才點得進去);使用組織含下層的加註「(含下層)」。
- `BankAccountViewPage`:頂部列(REACT-16:[← 返回列表] …… [設定使用組織] / [停用帳戶](或 [重新啟用])/ [刪除帳戶] 看 `canEdit`,有交易時 [刪除帳戶] 停用並提示;[登記交易] 看 `canRecordTransaction`,在最右)、標題卡(戶名、狀態、使用組織)、餘額 / 期間收 / 期間支、篩選(`TransactionFiltersBar`;網址 `transactions`:期間預設本月 1 日到今天)、交易清單([沖正] 看 `abilities.canReverse`)、帳戶設定(`canEdit`;有交易時期初兩欄唯讀,只有 [儲存])。
- `CashLedgerTab`:分店選擇器 `OrgTreeSelect scope="visible"`、小金庫卡片、流水篩選(類型、收銀點、日期;手機是分店選擇器 + [篩選] 同一列)、流水清單(批售收入的經手人寫在外部那一端);`?movementId=` 帶到那一筆的分店與日期並標亮。
- `OutstandingTab`:每列按鈕(`canSettle`)開 `SettlementDialog`。
- `CustomerAdvancesTab`(`view-customer-advances`;AC-08):客戶、分店、餘額 + 客戶欠店 / 店欠客戶標籤、最近一筆、狀態;右上 [+ 新增客戶帳戶](`edit-customer-advance-account`,`CustomerAdvanceAccountDialog`)。
- `CustomerAdvancePage`(AC-09):頂部列 [← 返回列表] …… [停用帳戶] / [刪除帳戶](`canEdit`);餘額 / 期間增加 / 期間減少;期間與類型篩選沿用 `TransactionFiltersBar`(網址 `?transactions=`);交易清單每列 [沖正] / 已沖正 / 交班後;帳戶設定(客戶名稱、電話、備註)。
- `UnredeemedPrizesTab`(`view-unredeemed-prizes`;AC-10):日期、分店、刮刮樂(外店的張前面標「外店」,`useTicketText`)、中獎金額、稅額、給客戶、扣款帳戶、狀態;狀態篩選與未領獎合計;右上 [+ 登記銀未兌](`record-unredeemed-prize`,`RecordUnredeemedPrizeDialog`,AC-11a:照片 `UnredeemedPrizePhotoField` 還沒選是 [拍照] / [選照片]、選了是縮圖 + [重拍] / [換一張],先壓縮成最長邊 1600px、品質 0.8、上限 2MB 再上傳;編號欄可刷;`UnredeemedPrizeDebitFields` 選了扣款帳戶才出現扣款金額,沒手動改過就跟著給客戶金額)。點列開詳情 `UnredeemedPrizeDetailDialog`(AC-11c):照片、改過的稅額並列系統值、扣款帳戶與扣款金額、[已領獎](AC-11b)/ [沖正] 看 `abilities`。網址狀態 `prizes`(狀態篩選)、`prize`(打開的那一筆;銀行帳戶交易摘要的連結)、`register`(店面兌獎帶入的分店、編號、金額)。
- `PeriodCloseTab`(`accounts.close-period`):月份列表(月份、狀態、關帳時間、關帳人);[關帳] 只在 `canClose` 那一列,開 `PeriodCloseDialog`(檢查清單:✓ 通過 / ✕ 擋下 / ! 只警告、快照預覽、輸入月份確認;輸入相同且 `canClose` 才能按);已關帳的 [快照] 開 `PeriodSnapshotDialog`。兩個彈窗在手機全螢幕。
- 三尺寸:平板 / 手機照規則(Figma 標「規則」,RW-01);手機(< `sm`)交易清單與現金流水的篩選是 [篩選] + 底部抽屜(`FilterDrawer`;Figma AC-02b / AC-04b,改草稿、按 [套用] 才寫回網址),平板以上攤開一列、改了立刻套用;彈窗在手機全螢幕,`SettlementPanel` 的收付歷程在手機改成清單。五個清單(銀行帳戶、交易清單、現金流水、待結清款項、關帳月份)都經 `AccountsList`:平板以上是表格(以最小寬度橫向捲動),手機(< `sm`)每列一張卡片 —— 標題列(銀行帳戶 = 戶名 + 狀態;交易 / 現金流水 = 時間 · 類型;待結清 = 單據 + 差額;關帳 = 月份 + 狀態)、其餘欄位一行一個「欄名 … 值」(值靠右)、列內按鈕([沖正]、[付款] 等、[關帳] / [快照])在卡片底部;按鈕條件與表格相同。

正本:`apps/admin/src/pages/project/lottery/accounts/`、`apps/admin/src/components/project/lottery/SettlementPanel/`

## 錯誤碼

一律通用碼 `FORBIDDEN` / `NOT_FOUND` / `VALIDATION_FAILED`(GQL-04),細分放 `extensions.reason`:

欄位錯誤(新增帳戶、帳戶設定、登記交易、沖正、收付 / 沖正收付視窗):`fields` 指到的那一欄下寫原因 —— 細分過的碼(帳戶重複、有交易鎖定、帳戶不能用、超過小金庫……)寫原因,沒有 reason 寫該欄的格式要求;視窗上方只放通用句(REACT-18;`accounts/account-field-errors.ts`、`SettlementPanel/settlement-text.ts`)。

| reason                                           | 何時                                                                                                                         |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `BANK_ACCOUNT_DUPLICATE`                         | 同租戶同銀行代碼 + 帳號                                                                                                      |
| `BANK_ACCOUNT_HAS_TRANSACTIONS`                  | 有交易後改期初餘額 / 期初日期、或刪除                                                                                        |
| `BANK_ACCOUNT_INACTIVE`                          | 停用的帳戶登記交易 / 付款                                                                                                    |
| `ALREADY_REVERSED`                               | 已沖正過、或沖正一筆沖正                                                                                                     |
| `SETTLEMENT_UNKNOWN`                             | 單據沒登記收付 / 不參與收付 / 沒有那一邊                                                                                     |
| `SETTLEMENT_NOTHING_DUE`                         | 那一顆按鈕先填 ≤ 0;銀行登記交易選的單據沒有待退 / 待收                                                                       |
| `BANK_ACCOUNT_NOT_USABLE`                        | 帳戶的使用組織不含這一邊的分店                                                                                               |
| `NO_OPEN_SHIFT`                                  | 現金來源選抽屜但沒有開著的班                                                                                                 |
| `CASH_POINT_NOT_AT_BRANCH`                       | 現金來源選的抽屜不是這一邊分店的收銀點                                                                                       |
| `AMOUNT_EXCEEDS_VAULT`                           | 收付從小金庫付現超過小金庫應有(扣掉審核中日結的存入;店面 `store-error.ts` 的同一個 reason)                                   |
| `SETTLEMENT_NOT_CLEARED`                         | lifecycle 守門(`FORBIDDEN` 的 reason):作廢 / 駁回前淨額 ≠ 0                                                                  |
| `PERIOD_CLOSE_INVALID`                           | 月份不是 `YYYY-MM`;輸入的確認月份和要關的月份不同(`fields: confirmMonth`)                                                    |
| `PERIOD_NOT_ENDED`                               | 關本月或未來的月份                                                                                                           |
| `PERIOD_ALREADY_CLOSED`                          | 重關(含兩人同時關同一個月的後到者)                                                                                           |
| `PERIOD_OUT_OF_ORDER`                            | 不是下一個要關的月份(跳過更早的未關帳月份)                                                                                   |
| `PERIOD_SHIFTS_NOT_CLOSED`                       | 那個月(含更早)開的班還沒送出交班結帳                                                                                         |
| `PERIOD_PENDING_DOCUMENTS`                       | 那個月有審核中(含已退回待更正)的撤銷售出申請、現金更正單、結帳確認申請                                                       |
| `CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE`             | 同一家店同名的客戶帳戶(`fields: name`)                                                                                       |
| `CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS`      | 刪除有交易的客戶帳戶                                                                                                         |
| `CUSTOMER_ADVANCE_ACCOUNT_NOT_USABLE`            | 交班結帳選了別家店或停用的客戶帳戶(看板是店面的同名 reason)                                                                  |
| `UNREDEEMED_PRIZE_CLAIMED`                       | 沖正已領獎的銀未兌的扣款(要先沖正那筆兌獎入帳)                                                                               |
| `UNREDEEMED_PRIZE_NOT_UNCLAIMED`                 | [已領獎] / 沖正一筆已不是未領獎的銀未兌                                                                                      |
| `UNREDEEMED_PRIZE_PHOTO_INVALID`                 | 銀未兌照片不是 `UNREDEEMED_PRIZE_PHOTO` 的路徑(`fields: photoPath`)                                                          |
| `TICKET_CODE_INVALID` / `TICKET_CODE_NEEDS_BACK` | 銀未兌的刮刮樂編號看不懂 / 對不到本店要刷背面(`fields: ticketCode`)                                                          |
| `TICKET_ALREADY_REDEEMED`                        | 那張刮刮樂已在店面兌獎或登記過銀未兌(票號鎖;`fields: ticketCode`)                                                            |
| `PERIOD_CLOSED`                                  | 選的時間落在已關帳的月份(`PeriodLock`;店面的開班 / 改對應排班是 `VALIDATION_FAILED`,兩張表單的掛接點是 `FORBIDDEN` + reason) |

正本:`apps/api/src/project/lottery/accounts/accounts-error.ts`

## 稽核

targetType `lottery_bank_account` / `lottery_bank_transaction` / `lottery_cash_movement` / `lottery_period_close` / `lottery_customer_advance_account` / `lottery_customer_advance_transaction` / `lottery_unredeemed_prize`(動作 `lottery-unredeemed-prize.create` / `.claim` / `.unclaim` / `.reverse`);客戶代墊款動作 `lottery-customer-advance-account.create` / `.edit` / `.delete`、`lottery-customer-advance-transaction.create` / `.reverse`;動作 `lottery-bank-account.create` / `.edit` / `.delete`、`lottery-bank-transaction.create` / `.reverse`、`lottery-cash-movement.create` / `.reverse`(收付的現金)、`lottery-period.close`(after:`month`)。帳戶的 `before` / `after` 只放有變的欄位,使用組織以 `ShareOrg` 形狀記。

正本:`apps/api/src/project/lottery/accounts/accounts-audit.ts`

## 測試

- `packages/domain/src/project/lottery-accounts/lottery-accounts.test.ts`:類型與方向、從 → 到、規格 9 的進貨單 ①–⑤ 驗算、調貨單例、分次付款例、待結清種類。
- `apps/api/src/project/lottery/accounts/accounts.test.ts`(TEST-07):期初鎖定 / 刪除 / 停用、可見範圍(列表與單筆 `NOT_FOUND`、共用進來的只能看)、權限、交易方向與餘額、沖正(原交易不改、不能沖兩次;掛在單據上的要那一邊的收付權限)、沖正存入連動存銀行流水、提領的現金去向(寫銀行提領流水、沒選只扣銀行、分店要在使用組織裡、只有提領能選)與沖正扣回超過小金庫應有擋下 / 剛好等於可以、小金庫只由流水算 + schema 與 repository 檢查、收付(分次付款、待結清、候選、作廢 / 駁回守門、帳戶使用組織、現金來源、從小金庫付現超過應有擋下 / 剛好等於可以)、結清標記(結清後不再讀、沖正回到待確認、某個時點照樣算、指令數與張數無關)。收付用三種測試單據登記驗(進貨型、調貨型、只有收款方的批售型:依單據區分的參與狀態、待收 / 待退、自動記帳、某個時點照當時狀態、退款與沖正的小金庫守門、沖正權限)。
- `apps/db-migrator/seeds/project/accounts.test.ts`:模組宣告與開通角色配方;`apps/db-migrator/src/project/customer-advance-role-grants-migration.test.ts`:既有租戶補權限。
- `apps/api/src/project/lottery/store/store.test.ts`(TEST-07)「客戶代墊款」:帳戶選單、收回、別家店的帳戶、支付上限(M-2)與抽屜上限、沖正(抽屜回補、重複沖正、交班後的 `postCloseOf`、店員沒有權限)。
- `apps/admin/src/pages/project/lottery/accounts/CustomerAdvancesTab/CustomerAdvances.test.tsx`(TEST-08):分頁、權限、新增(重名)、詳情與沖正。
- 銀未兌:`packages/domain/src/project/lottery-accounts/unredeemed-prize.test.ts`(稅額各自四捨五入、5,000 門檻);`apps/api/src/project/lottery/accounts/unredeemed-prizes.test.ts`(TEST-07:登記寫扣款與鎖、照片 / 關帳月份 / 重複票號、[已領獎] 與沖正入帳回到未領獎、沖正扣款、權限與可見範圍);`apps/api/src/project/lottery/redemption/redemption.test.ts`(兌獎寫鎖、撤銷放鎖、已登記成銀未兌擋兌);`apps/db-migrator/src/project/unredeemed-prize-migrations.test.ts`(既有租戶補權限、既有兌獎補鎖);`apps/admin/src/pages/project/lottery/accounts/UnredeemedPrizesTab/UnredeemedPrizes.test.tsx`、`store/redemption/RedemptionUnredeemedPrize.test.tsx`(TEST-08)。
- `packages/domain/src/project/lottery-accounts/period-close.test.ts`:月份期間(10/31 23:59:59.999 算 10 月)、依序、月份列表。
- `apps/api/src/project/lottery/period-close/period-close.test.ts`(TEST-07):沒有 `close-period` → `FORBIDDEN`;跳過 9 月關 10 月、關本月、重關、確認月份不同 → 擋下;沒結帳的班 → 擋;三種單據審核中落在那個月 → 擋(11 月的不擋);沒被日結涵蓋的班 → 警告並記快照;CL1 第四項(必須的店沒補點 → 擋、月底後才補 → 仍擋、改成只提醒 → 警告、最後一次日結前補點 → 通過,快照寫 `renumber`);月底餘額 / 小金庫只算到 10/31 23:59:59.999;`assertPeriodOpen` 的邊界;關帳逾期(3 號、上月未關 → 提醒;2 號不寄;已關不寄)。退款班次 / 現金更正位置 / 開班選排班的擋下在店面的 `store-forms.test.ts`、`store.test.ts`。
- `apps/admin/src/pages/project/lottery/accounts/PeriodCloseTab/PeriodCloseTab.test.tsx`(TEST-08):分頁看 `close-period`、[關帳] 只在最早的未關帳月份、檢查清單與快照預覽、輸入月份確認、擋下時不能按、第四項張數店月底補點編號(擋下附 [到刮刮樂設定]、只提醒可關)、[快照];手機是卡片、平板以上是表格。
- `apps/admin/src/pages/project/lottery/accounts/AccountsPage/AccountsPage.test.tsx`(TEST-08):分頁依 `view-*` 權限、[+ 新增帳戶]、即時現金帳、待結清款項的按鈕與付款視窗、帳戶詳情的按鈕依 abilities(掛在單據上的交易要那一邊的收付權限才有 [沖正])、沖正。
- `apps/admin/src/pages/project/lottery/accounts/AccountsPage/AccountsMobileFilter.test.tsx`(TEST-08):手機交易清單與現金流水的 [篩選] 底部抽屜(套用才改查、數量、[清除] 回預設且保留分店);平板與電腦攤開一列、沒有 [篩選]。
- `apps/admin/src/pages/project/lottery/accounts/AccountsList/AccountsList.test.tsx`(TEST-08):銀行帳戶、交易清單、現金流水、待結清款項在手機是卡片、平板以上是表格;卡片上的按鈕照 abilities / `canSettle`,銀行帳戶卡片點進詳情(關帳月份的卡片在 `PeriodCloseTab.test.tsx`)。

## 使用者說明(help.md)

`apps/admin/src/md/module-help/project/additions/accounts.help.md`。

## 平台視角備註

- 根組織站在自己身上看不到任何租戶的帳戶(帳戶都屬於租戶);要看某租戶的帳戶先切進那個租戶。
- 收付的單據登記、日結起算點、開著的班的查詢都是程式登記(模組層級的登記表),不是租戶設定。
- 關帳是各租戶自己的(根組織沒有關帳分頁的資料);示範機構清空時依 `tenantId` 刪(`project/database/tenant-purge.ts`)。
