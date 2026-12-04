/**
 * data:已開通租戶的「租戶管理員」副本補上之後才加的模組(專案 ADR-0001;正本 `docs/modules/project/lottery-onboarding.md`
 * 「已開通的租戶補上新功能」)。
 *
 * seed 新增的模組只進租戶管理員模板,既有租戶的副本拿不到(ADR-0009);副本是租戶下放權限的上限,不補則租戶管理員
 * 看不到新頁、也分不出去。之前四支補權限的 migration(批售、農會、客戶代墊款、銀未兌)只補「總部管理 / 店長 / 店員」,
 * 這支補副本。每個模組綁 `role_module` + 該模組自己的 `*`(同開通:一個模組一筆 `*`,ADR-0004):
 *
 * - 已綁 `purchasing.transfer`:批售單 `purchasing.wholesale` + 詳情 / 新增 / 編輯頁(判斷同批售的 migration)
 * - 已綁 `dealers.contacts`:批售客戶 `dealers.wholesale-customers` + 詳情 / 新增 / 編輯頁(同上)
 * - 已綁 `dealers`:農會 `dealers.farm-associations` + 詳情 / 新增 / 編輯頁
 * - 已綁 `accounts`:客戶代墊款帳戶詳情 `accounts.customer-advance-page`
 * - 已綁 `inventory`:期初建檔 `inventory.opening-page`(2026-11-24 加入,沒有補權限的 migration)
 *
 * 銀未兌與客戶代墊款的新權限掛在 `accounts` / `store` 上,副本綁的 `accounts.*`、`store.*` 已含,不用補。
 * 刮刮樂設定 `lottery-settings` 是頂層模組、沒有上層可判斷,不補(要開放由根組織在角色管理加)。
 *
 * 副本以 `settings.templateKey = "tenant-admin"` 找(不看名稱;租戶可改名),而且要屬於某個組織。
 * 種子模板本身沒有 `templateKey`,不會被選到;其他角色不動。沒綁上層模組的副本不補(根組織開通時沒勾、或租戶沒開放)。
 *
 * migration 在 seed 之前跑,這些模組與 `*` 權限可能還不存在:先照宣告補上(固定欄位),接著的 seed 以 key 認得同一筆、
 * 補齊其餘欄位。全新的資料庫(沒有副本、或還沒有上層模組)什麼都不做。
 *
 * 冪等:模組、權限、關聯都以 key 找、沒有才新增;重跑不會重複。只新增、不動既有授權,`down` 不做事。
 */

/** 要補的模組(父在前;欄位同 `seeds/project/` 的宣告;遷移檔不 import 套件)。 */
const MODULES = [
  [
    "purchasing.wholesale",
    "purchasing",
    "批售單",
    "link",
    4,
    "wholesale",
    "form",
  ],
  [
    "purchasing.wholesale.view-page",
    "purchasing.wholesale",
    "詳情",
    "hidden",
    1,
    "view-page",
    "fixed",
  ],
  [
    "purchasing.wholesale.create-page",
    "purchasing.wholesale",
    "新增",
    "hidden",
    2,
    "create-page",
    "fixed",
  ],
  [
    "purchasing.wholesale.edit-page",
    "purchasing.wholesale",
    "編輯",
    "hidden",
    3,
    "edit-page",
    "fixed",
  ],
  [
    "dealers.wholesale-customers",
    "dealers",
    "批售客戶",
    "hidden",
    5,
    null,
    "fixed",
  ],
  [
    "dealers.wholesale-customers.view-page",
    "dealers.wholesale-customers",
    "批售客戶詳情",
    "hidden",
    1,
    "wholesale-customer-view-page",
    "fixed",
  ],
  [
    "dealers.wholesale-customers.create-page",
    "dealers.wholesale-customers",
    "新增批售客戶",
    "hidden",
    2,
    "wholesale-customer-create-page",
    "fixed",
  ],
  [
    "dealers.wholesale-customers.edit-page",
    "dealers.wholesale-customers",
    "編輯批售客戶",
    "hidden",
    3,
    "wholesale-customer-edit-page",
    "fixed",
  ],
  ["dealers.farm-associations", "dealers", "農會", "hidden", 6, null, "fixed"],
  [
    "dealers.farm-associations.view-page",
    "dealers.farm-associations",
    "農會詳情",
    "hidden",
    1,
    "farm-association-view-page",
    "fixed",
  ],
  [
    "dealers.farm-associations.create-page",
    "dealers.farm-associations",
    "新增農會",
    "hidden",
    2,
    "farm-association-create-page",
    "fixed",
  ],
  [
    "dealers.farm-associations.edit-page",
    "dealers.farm-associations",
    "編輯農會",
    "hidden",
    3,
    "farm-association-edit-page",
    "fixed",
  ],
  [
    "accounts.customer-advance-page",
    "accounts",
    "客戶代墊款帳戶詳情",
    "hidden",
    2,
    "customer-advance-page",
    "fixed",
  ],
  [
    "inventory.opening-page",
    "inventory",
    "期初建檔",
    "hidden",
    2,
    "opening-page",
    "fixed",
  ],
];

/** 開頭是 `prefix` 的模組(自己 + 底下的頁)。 */
const subtree = (prefix) =>
  MODULES.map(([key]) => key).filter(
    (key) => key === prefix || key.startsWith(`${prefix}.`),
  );

/** 看副本有沒有綁 `when` 決定要不要補;補的模組各綁自己的 `*`。 */
const GRANTS = [
  { when: "purchasing.transfer", modules: subtree("purchasing.wholesale") },
  { when: "dealers.contacts", modules: subtree("dealers.wholesale-customers") },
  { when: "dealers", modules: subtree("dealers.farm-associations") },
  { when: "accounts", modules: subtree("accounts.customer-advance-page") },
  { when: "inventory", modules: subtree("inventory.opening-page") },
];

const wildcard = (key) => `${key}.*`;

/** 補上模組(父不存在 = 這個環境還沒種過,跳過)與它這一層的 `*` 權限;回 key → _id。 */
async function ensureModules(db) {
  const modules = db.collection("modules");
  const permissions = db.collection("permissions");
  const moduleIds = new Map();
  const permissionIds = new Map();
  const now = new Date();
  for (const [
    key,
    parentKey,
    name,
    sidebarType,
    order,
    route,
    engine,
  ] of MODULES) {
    const parent = await modules.findOne({ key: parentKey });
    if (parent === null) {
      continue;
    }
    await modules.updateOne(
      { key },
      {
        $setOnInsert: {
          key,
          name,
          parentId: parent._id,
          ancestors: [...(parent.ancestors ?? []), parent._id],
          sidebarType,
          order,
          route,
          engine,
          enabled: true,
          isSystem: true,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
    const module = await modules.findOne({ key }, { projection: { _id: 1 } });
    moduleIds.set(key, module._id);
    await permissions.updateOne(
      { key: wildcard(key) },
      {
        $setOnInsert: {
          key: wildcard(key),
          moduleId: module._id,
          name: "全部",
          enabled: true,
          isSystem: true,
          source: "seed",
          retiredAt: null,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true },
    );
    const permission = await permissions.findOne(
      { key: wildcard(key) },
      { projection: { _id: 1 } },
    );
    permissionIds.set(key, permission._id);
  }
  return { moduleIds, permissionIds };
}

/** 要補的角色:屬於某個組織的租戶管理員副本(`settings.templateKey`;沒軟刪除)。 */
async function tenantAdminCopies(db) {
  const found = await db
    .collection("roles")
    .find(
      { deletedAt: null, "settings.templateKey": "tenant-admin" },
      { projection: { _id: 1 } },
    )
    .toArray();
  const owned = new Set(
    (
      await db
        .collection("core_relationships")
        .find(
          {
            type: "org_role",
            secondId: { $in: found.map((role) => role._id) },
          },
          { projection: { secondId: 1 } },
        )
        .toArray()
    ).map((link) => String(link.secondId)),
  );
  return found.filter((role) => owned.has(String(role._id)));
}

/**
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
export const up = async (db) => {
  const copies = await tenantAdminCopies(db);
  if (copies.length === 0) {
    return;
  }
  const { moduleIds, permissionIds } = await ensureModules(db);
  const relations = db.collection("core_relationships");
  const now = new Date();
  for (const { _id: roleId } of copies) {
    for (const { when, modules } of GRANTS) {
      const upper = await db.collection("modules").findOne({ key: when });
      const bound =
        upper !== null &&
        (await relations.findOne({
          type: "role_module",
          firstId: roleId,
          secondId: upper._id,
        })) !== null;
      if (!bound) {
        continue;
      }
      const links = modules.flatMap((key) => [
        ["role_module", moduleIds.get(key)],
        ["role_permission", permissionIds.get(key)],
      ]);
      for (const [type, secondId] of links) {
        if (secondId === undefined) {
          continue;
        }
        await relations.updateOne(
          { type, firstId: roleId, secondId, thirdId: null },
          { $setOnInsert: { createdAt: now, updatedAt: now } },
          { upsert: true },
        );
      }
    }
  }
};

export const down = async () => {};
