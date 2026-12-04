/**
 * data:已開通的租戶補上銀未兌(客戶回饋 2026-12 B8)的權限。
 *
 * 開通腳本對已有權限的角色不覆蓋,重跑補不到。這裡對每個租戶補:
 *
 * - 「店長」(有綁 `accounts`):`view-unredeemed-prizes`、`record-unredeemed-prize`、`reverse-unredeemed-prize`
 * - 「總部管理」不用補:`accounts.*` 已含這三條(wildcard 由 seed 產生)
 *
 * 銀未兌是帳戶管理的一個分頁(不是模組節點),詳情是列上點開的彈窗:沒有新模組。
 * 不動租戶管理員副本(租戶的天花板):既有租戶的新權限由根組織逐一開放(ADR-0009)。
 * 角色以名稱完全相同找(同開通腳本),而且要屬於某個組織(排除種子模板)。
 *
 * migration 在 seed 之前跑,權限可能還不存在:先照宣告補上(固定欄位),接著的 seed 以 key 認得同一筆、補齊其餘欄位。
 * 全新的資料庫(還沒有帳戶管理模組)什麼都不做。
 *
 * 冪等:權限、關聯都以 key 找、沒有才新增;重跑不會重複。只新增、不動既有授權,`down` 不做事。
 */

/** 要補的權限(欄位同 `seeds/project/accounts.ts`;遷移檔不 import 套件)。 */
const PERMISSIONS = [
  {
    key: "accounts.view-unredeemed-prizes",
    moduleKey: "accounts",
    name: "銀未兌分頁",
    description: "看得到銀未兌分頁與詳情(只能查看)",
  },
  {
    key: "accounts.record-unredeemed-prize",
    moduleKey: "accounts",
    name: "登記銀未兌",
    description:
      "[+ 登記銀未兌]、[已領獎](含店面兌獎超過 5,000 提示的 [登記銀未兌])",
  },
  {
    key: "accounts.reverse-unredeemed-prize",
    moduleKey: "accounts",
    name: "沖正銀未兌",
    description: "銀未兌的 [沖正](只限未領獎;扣款的那筆一起反向)",
  },
];

/** 角色 → 看哪個模組決定要不要補、補哪些權限。 */
const GRANTS = {
  店長: {
    when: "accounts",
    permissions: PERMISSIONS.map((permission) => permission.key),
  },
};

/** 補上權限(擁有的模組不存在 = 這個環境還沒種過,回 null);回 key → _id。 */
async function ensurePermissions(db) {
  const permissions = db.collection("permissions");
  const owner = await db
    .collection("modules")
    .findOne({ key: "accounts" }, { projection: { _id: 1 } });
  if (owner === null) {
    return null;
  }
  const now = new Date();
  const ids = new Map();
  for (const declared of PERMISSIONS) {
    await permissions.updateOne(
      { key: declared.key },
      {
        $setOnInsert: {
          key: declared.key,
          moduleId: owner._id,
          name: declared.name,
          description: declared.description,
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
      { key: declared.key },
      { projection: { _id: 1 } },
    );
    ids.set(declared.key, permission._id);
  }
  return ids;
}

/** 要補的角色:屬於某個組織的「店長」(沒軟刪除;租戶管理員副本不算)。 */
async function rolesToGrant(db) {
  const found = await db
    .collection("roles")
    .find(
      {
        deletedAt: null,
        name: { $in: Object.keys(GRANTS) },
        "settings.templateKey": { $ne: "tenant-admin" },
      },
      { projection: { name: 1 } },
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
  return found.flatMap((role) =>
    owned.has(String(role._id))
      ? [{ _id: role._id, grant: GRANTS[role.name] }]
      : [],
  );
}

/**
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
export const up = async (db) => {
  const roles = await rolesToGrant(db);
  if (roles.length === 0) {
    return;
  }
  const ids = await ensurePermissions(db);
  if (ids === null) {
    return;
  }
  const relations = db.collection("core_relationships");
  const now = new Date();
  for (const { _id: roleId, grant } of roles) {
    const sibling = await db.collection("modules").findOne({ key: grant.when });
    const bound =
      sibling !== null &&
      (await relations.findOne({
        type: "role_module",
        firstId: roleId,
        secondId: sibling._id,
      })) !== null;
    if (!bound) {
      continue;
    }
    for (const key of grant.permissions) {
      const secondId = ids.get(key);
      if (secondId === undefined) {
        continue;
      }
      await relations.updateOne(
        { type: "role_permission", firstId: roleId, secondId, thirdId: null },
        { $setOnInsert: { createdAt: now, updatedAt: now } },
        { upsert: true },
      );
    }
  }
};

export const down = async () => {};
