/**
 * data:已開通的租戶補上期初建檔頁(`inventory.opening-page`,2026-11-24 加入)的權限(期初建檔規格;
 * 正本 `docs/modules/project/inventory.md`)。照抄 `20261204120000_data_customer-advance-role-grants.js` 的做法。
 *
 * 期初建檔頁加入時沒有補權限的 migration;更早開通的租戶,開通腳本建的角色沒有這個頁(開通腳本對已有權限的角色
 * 不覆蓋,重跑補不到)。這裡照開通配方(`seeds/project/onboarding/role-grants/inventory.ts`)對每個租戶補:
 *
 * - 「總部管理」(有綁 `inventory`):期初建檔頁模組 + `inventory.opening-page.*`(`inventory.*` 已含 `inventory.opening`)
 * - 「店長」(有綁 `inventory`):期初建檔頁模組 + `inventory.opening`
 *
 * 租戶管理員副本由 `20261205120000_data_tenant-admin-new-modules.js` 補(專案 ADR-0001)。
 * 角色以名稱完全相同找(同開通腳本),而且要屬於某個組織(排除種子模板與租戶管理員副本)。
 *
 * migration 在 seed 之前跑,模組與權限可能還不存在:先照宣告補上(固定欄位),接著的 seed 以 key 認得同一筆、
 * 補齊其餘欄位。全新的資料庫(還沒有庫存管理模組)什麼都不做。
 *
 * 冪等:模組、權限、關聯都以 key 找、沒有才新增;重跑不會重複。只新增、不動既有授權,`down` 不做事。
 */

const PAGE = "inventory.opening-page";

/** 要補的模組(欄位同 `seeds/project/inventory.ts`;遷移檔不 import 套件)。 */
const MODULE = {
  key: PAGE,
  parentKey: "inventory",
  name: "期初建檔",
  sidebarType: "hidden",
  order: 2,
  route: "opening-page",
  engine: "fixed",
};

/** 要補的權限(欄位同 seed 宣告)。 */
const PERMISSIONS = [
  {
    key: `${PAGE}.*`,
    moduleKey: PAGE,
    name: "全部",
    description: null,
  },
  {
    key: "inventory.opening",
    moduleKey: "inventory",
    name: "期初建檔",
    description:
      "導入時把店裡現有的本建進系統、作廢建錯的本、期初更正(庫存管理 [期初建檔]、本的詳情、盤點與全店重刷)",
  },
];

/** 角色 → 看哪個模組決定要不要補、補哪些模組與權限。 */
const GRANTS = {
  總部管理: { when: "inventory", modules: [PAGE], permissions: [`${PAGE}.*`] },
  店長: {
    when: "inventory",
    modules: [PAGE],
    permissions: ["inventory.opening"],
  },
};

/** 補上模組(父不存在 = 這個環境還沒種過,回 null)與權限;回 key → _id。 */
async function ensureDeclarations(db) {
  const modules = db.collection("modules");
  const permissions = db.collection("permissions");
  const now = new Date();
  const parent = await modules.findOne({ key: MODULE.parentKey });
  if (parent === null) {
    return null;
  }
  await modules.updateOne(
    { key: MODULE.key },
    {
      $setOnInsert: {
        key: MODULE.key,
        name: MODULE.name,
        parentId: parent._id,
        ancestors: [...(parent.ancestors ?? []), parent._id],
        sidebarType: MODULE.sidebarType,
        order: MODULE.order,
        route: MODULE.route,
        engine: MODULE.engine,
        enabled: true,
        isSystem: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  );
  const ids = new Map();
  const page = await modules.findOne(
    { key: MODULE.key },
    { projection: { _id: 1 } },
  );
  ids.set(MODULE.key, page._id);
  for (const declared of PERMISSIONS) {
    const owner = await modules.findOne(
      { key: declared.moduleKey },
      { projection: { _id: 1 } },
    );
    if (owner === null) {
      continue;
    }
    await permissions.updateOne(
      { key: declared.key },
      {
        $setOnInsert: {
          key: declared.key,
          moduleId: owner._id,
          name: declared.name,
          ...(declared.description === null
            ? {}
            : { description: declared.description }),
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

/** 要補的角色:屬於某個組織的「總部管理」「店長」(沒軟刪除;租戶管理員副本不算)。 */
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
  const ids = await ensureDeclarations(db);
  if (ids === null) {
    return;
  }
  const relations = db.collection("core_relationships");
  const now = new Date();
  for (const { _id: roleId, grant } of roles) {
    const upper = await db.collection("modules").findOne({ key: grant.when });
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
    const links = [
      ...grant.modules.map((key) => ["role_module", ids.get(key)]),
      ...grant.permissions.map((key) => ["role_permission", ids.get(key)]),
    ];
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
};

export const down = async () => {};
