/**
 * data:已開通的租戶,「店長」補上進貨單建單權限(使用者 2026-12-06 定:店長可以自己進貨、扣款來源選進貨分店的小金庫,
 * 規格 8.2;開通配方 `seeds/project/onboarding/role-grants/purchasing.purchase.ts` 同日改成店長可以建單)。
 * 照 `20261205130000_data_opening-page-role-grants.js` 的做法。
 *
 * 開通腳本對已有權限的角色不覆蓋,重跑補不到;這裡對每個租戶的「店長」(有綁 `purchasing.purchase`)補:
 * 新增頁、編輯頁兩個隱藏頁模組 + `create` / `edit` / `delete` + `create-page.*` / `edit-page.*`。
 * **不給結算**(`settle`,進貨單結算的一邊是總部,規格 9)。
 *
 * 角色以名稱完全相同找(同開通腳本),而且要屬於某個組織(排除種子模板與租戶管理員副本)。
 * 進貨單的模組與權限早就由 seed 建好;這個環境還沒有(全新資料庫)就略過那一筆。
 *
 * 冪等:關聯以 (type, firstId, secondId) 找、沒有才新增;重跑不會重複。只新增、不動既有授權,`down` 不做事。
 */

const P = "purchasing.purchase";
const MODULES = [`${P}.create-page`, `${P}.edit-page`];
const PERMISSIONS = [
  `${P}.create`,
  `${P}.edit`,
  `${P}.delete`,
  `${P}.create-page.*`,
  `${P}.edit-page.*`,
];

async function idsOf(db, collection, keys) {
  const rows = await db
    .collection(collection)
    .find({ key: { $in: keys } }, { projection: { key: 1 } })
    .toArray();
  return rows.map((row) => row._id);
}

/** 屬於某個組織、沒軟刪除的「店長」(租戶管理員副本不算)。 */
async function managers(db) {
  const found = await db
    .collection("roles")
    .find(
      {
        deletedAt: null,
        name: "店長",
        "settings.templateKey": { $ne: "tenant-admin" },
      },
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
  const purchase = await db.collection("modules").findOne({ key: P });
  if (purchase === null) {
    return;
  }
  const roles = await managers(db);
  if (roles.length === 0) {
    return;
  }
  const moduleIds = await idsOf(db, "modules", MODULES);
  const permissionIds = await idsOf(db, "permissions", PERMISSIONS);
  const relations = db.collection("core_relationships");
  const now = new Date();
  for (const role of roles) {
    const bound = await relations.findOne({
      type: "role_module",
      firstId: role._id,
      secondId: purchase._id,
    });
    if (bound === null) {
      continue;
    }
    const links = [
      ...moduleIds.map((id) => ["role_module", id]),
      ...permissionIds.map((id) => ["role_permission", id]),
    ];
    for (const [type, secondId] of links) {
      await relations.updateOne(
        { type, firstId: role._id, secondId, thirdId: null },
        { $setOnInsert: { createdAt: now, updatedAt: now } },
        { upsert: true },
      );
    }
  }
};

export const down = async () => {};
