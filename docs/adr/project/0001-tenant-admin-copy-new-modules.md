# 專案新增模組:既有租戶的租戶管理員副本也由 migration 補

> 底座決策見 ADR-0009「開通」的「影響」;現況與做法見 `docs/modules/project/lottery-onboarding.md`「已開通的租戶補上新功能」。

## 決策

- 專案新增模組(seed 宣告新節點)時,除了用 migration 補開通時建立的角色(總部管理 / 店長 / 店員),**也用 migration 補既有租戶的租戶管理員副本**:綁新模組(`role_module`)+ 該模組自己的 `*`(`role_permission`),和開通時複製模板的形狀一樣(ADR-0004:一個模組一筆 `*`)。
- **只補已綁上層模組的副本**:上層 = 新模組掛的那一塊功能(例:農會看 `dealers`、客戶代墊款帳戶詳情看 `accounts`、批售單看 `purchasing.transfer`)。根組織開通時沒勾、或之後拿掉的,不補。
- 副本以 `roles.settings.templateKey = "tenant-admin"` 找(不看名稱),而且要屬於某個組織;種子模板與其他角色不動。
- 寫法同其他補權限的 migration:冪等、只新增、`down` 不做事;在 seed 之前跑,模組與 `*` 還不存在時先照宣告補上;全新資料庫什麼都不做。
- 只新增權限、不新增模組的功能(例:銀未兌)不用補副本:副本綁的是各模組的 `*`,自動涵蓋同一層的新權限。
- 頂層的新模組沒有上層可判斷,不補;要開放由根組織在角色管理授予(同 ADR-0009 原本的做法)。

第一支:`apps/db-migrator/migrations/project/20261205120000_data_tenant-admin-new-modules.js`(批售單、批售客戶、農會、客戶代墊款帳戶詳情、期初建檔)。在它之前的四支補權限 migration(`20261126120000_data_wholesale-role-grants.js`、`20261203120000_data_farm-association-role-grants.js`、`20261204120000_data_customer-advance-role-grants.js`、`20261204140000_data_unredeemed-prize-role-grants.js`)開頭寫「不動租戶管理員副本 …… 由根組織逐一開放」,是當時的做法;已發布的 migration 不能改寫(`apps/db-migrator/scripts/check-immutable-sources.mjs`),以本 ADR 與上面那支為準。期初建檔頁加入時連開通角色都沒補,同一次另以 `20261205130000_data_opening-page-role-grants.js` 補總部管理 / 店長(照開通配方)。

## 理由

- 副本是租戶下放權限的上限(ADR-0009:防越權只能下放副本裡有的;角色管理的「預設角色的天花板」)。不補,租戶管理員在側欄看不到新頁、在角色管理也分不出去;補了總部管理 / 店長卻沒補副本,會出現租戶管理員自己進不去、改不了下層角色的新頁。
- ADR-0009 的「由根組織逐一開放」在本專案以 migration 延伸:每次 release 的新模組是給全部租戶用的,逐一在畫面上補每個租戶的副本容易漏,而且租戶數增加後做不完;migration 在部署時一次補齊、可測、可重跑。
- 以「已綁上層模組」為條件,保留根組織開通時「這個租戶不開放某塊功能」的選擇:沒開放經銷商管理的租戶不會因為新的農會頁而多出經銷商相關的模組。

## 取捨

- 根組織若曾刻意只拿掉副本上的某個新模組、但保留上層,migration 會補回;目前沒有這種用法,遇到時由根組織在角色管理再拿掉(migration 只跑一次)。
- 條件只看副本**目前**綁的上層模組,不知道開通當時勾了什麼;開通後才被拿掉上層的副本一樣不補。
