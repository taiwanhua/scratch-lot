import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Db, MongoClient, ObjectId } from "mongodb";

import {
  SEED_ENTRY,
  TestMongo,
  startEntry,
} from "../../test/support/update-harness";

const MIGRATION = "20261205120000_data_tenant-admin-new-modules.js";

const WHOLESALE = [
  "purchasing.wholesale",
  "purchasing.wholesale.view-page",
  "purchasing.wholesale.create-page",
  "purchasing.wholesale.edit-page",
];
const WHOLESALE_CUSTOMERS = [
  "dealers.wholesale-customers",
  "dealers.wholesale-customers.view-page",
  "dealers.wholesale-customers.create-page",
  "dealers.wholesale-customers.edit-page",
];
const FARM_ASSOCIATIONS = [
  "dealers.farm-associations",
  "dealers.farm-associations.view-page",
  "dealers.farm-associations.create-page",
  "dealers.farm-associations.edit-page",
];
const CUSTOMER_ADVANCE = ["accounts.customer-advance-page"];
const OPENING = ["inventory.opening-page"];
const NEW_MODULES = [
  ...WHOLESALE,
  ...WHOLESALE_CUSTOMERS,
  ...FARM_ASSOCIATIONS,
  ...CUSTOMER_ADVANCE,
  ...OPENING,
];
const wildcards = (keys: readonly string[]) => keys.map((key) => `${key}.*`);

const mongo = new TestMongo("db-migrator-tenant-admin-new-modules");
const clients: MongoClient[] = [];

beforeAll(async () => {
  await mongo.start();
}, 60_000);

afterAll(async () => {
  for (const client of clients) {
    await client.close();
  }
  await mongo.stop();
}, 60_000);

async function openDatabase(databaseUri: string): Promise<Db> {
  const client = await MongoClient.connect(databaseUri);
  clients.push(client);
  return client.db();
}

async function update(databaseUri: string): Promise<void> {
  const result = await startEntry(SEED_ENTRY, [], databaseUri).done;
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
}

async function idOf(
  db: Db,
  collection: string,
  key: string,
): Promise<ObjectId> {
  const found = await db.collection(collection).findOne({ key });
  if (found === null) {
    throw new Error(`沒有 ${collection}.${key}`);
  }
  return found._id;
}

/** 一個角色(給了 `owner` 才有 org_role)綁幾個既有模組。 */
async function insertRole(
  db: Db,
  role: {
    name: string;
    settings?: Record<string, unknown>;
    owner?: ObjectId;
    modules: readonly string[];
  },
): Promise<ObjectId> {
  const roleId = new ObjectId();
  await db.collection("roles").insertOne({
    _id: roleId,
    name: role.name,
    settings: role.settings ?? {},
    enabled: true,
    deletedAt: null,
  });
  const links: { type: string; firstId: ObjectId; secondId: ObjectId }[] = [];
  if (role.owner !== undefined) {
    links.push({ type: "org_role", firstId: role.owner, secondId: roleId });
  }
  for (const key of role.modules) {
    links.push({
      type: "role_module",
      firstId: roleId,
      secondId: await idOf(db, "modules", key),
    });
  }
  for (const link of links) {
    await db
      .collection("core_relationships")
      .insertOne({ ...link, thirdId: null });
  }
  return roleId;
}

/** 角色綁的新模組與它們的 `*`。 */
async function grantedOf(db: Db, roleId: ObjectId) {
  const links = await db
    .collection("core_relationships")
    .find({
      firstId: roleId,
      type: { $in: ["role_module", "role_permission"] },
    })
    .toArray();
  const ids = links.map((link) => link.secondId as ObjectId);
  const [modules, permissions] = await Promise.all([
    db
      .collection("modules")
      .find({ _id: { $in: ids }, key: { $in: NEW_MODULES } })
      .toArray(),
    db
      .collection("permissions")
      .find({ _id: { $in: ids }, key: { $in: wildcards(NEW_MODULES) } })
      .toArray(),
  ]);
  return {
    modules: new Set(modules.map((item) => item.key as string)),
    permissions: new Set(permissions.map((item) => item.key as string)),
    // 同一條關聯不會重複
    unique: new Set(ids.map(String)).size === ids.length,
  };
}

const copy = { name: "租戶管理員", settings: { templateKey: "tenant-admin" } };

describe("遷移:已開通租戶的租戶管理員副本補上之後才加的模組(專案 ADR-0001)", () => {
  it("有綁上層才補(模組 + 各自的 `*`);沒綁、不屬於組織的副本、模板與其他角色不動;接著的 seed 補齊模組;重跑不變", async () => {
    const databaseUri = mongo.uri("copies");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);

    // 回到上線前:農會的模組與權限還不存在(走「遷移先照宣告補上」那條路)、這支遷移還沒跑過
    const farmIds = await Promise.all(
      FARM_ASSOCIATIONS.map((key) => idOf(db, "modules", key)),
    );
    const farmPermissions = await db
      .collection("permissions")
      .find({ moduleId: { $in: farmIds } })
      .toArray();
    await db.collection("core_relationships").deleteMany({
      secondId: { $in: [...farmIds, ...farmPermissions.map((row) => row._id)] },
    });
    await db
      .collection("permissions")
      .deleteMany({ moduleId: { $in: farmIds } });
    await db.collection("modules").deleteMany({ _id: { $in: farmIds } });
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });

    // 開通時全勾的副本;根組織已手動開放過批售單(不重複)
    const full = await insertRole(db, {
      ...copy,
      owner: new ObjectId(),
      modules: [
        "purchasing",
        "purchasing.transfer",
        "purchasing.wholesale",
        "dealers",
        "dealers.contacts",
        "accounts",
        "inventory",
      ],
    });
    // 只開了經銷商管理(沒有關係人):只補農會
    const dealersOnly = await insertRole(db, {
      ...copy,
      owner: new ObjectId(),
      modules: ["dealers", "dealers.view-page"],
    });
    // 沒綁任何上層模組:不補
    const storeOnly = await insertRole(db, {
      ...copy,
      owner: new ObjectId(),
      modules: ["store"],
    });
    // 不屬於任何組織的副本不動
    const unowned = await insertRole(db, { ...copy, modules: ["dealers"] });
    // 其他角色(同租戶的總部管理)不動
    const hq = await insertRole(db, {
      name: "總部管理",
      owner: new ObjectId(),
      modules: ["dealers", "accounts", "inventory"],
    });

    await update(databaseUri);

    expect(await grantedOf(db, full)).toEqual({
      modules: new Set(NEW_MODULES),
      permissions: new Set(wildcards(NEW_MODULES)),
      unique: true,
    });
    expect(await grantedOf(db, dealersOnly)).toEqual({
      modules: new Set(FARM_ASSOCIATIONS),
      permissions: new Set(wildcards(FARM_ASSOCIATIONS)),
      unique: true,
    });
    for (const role of [storeOnly, unowned, hq]) {
      expect(await grantedOf(db, role)).toEqual({
        modules: new Set(),
        permissions: new Set(),
        unique: true,
      });
    }

    // 種子模板沒有 templateKey,只由 seed 綁(全部非根組織專屬模組各一次,不重複)
    const template = await idOf(db, "roles", "tenant-admin");
    expect(
      await db.collection("roles").countDocuments({
        _id: template,
        "settings.templateKey": { $exists: true },
      }),
    ).toBe(0);
    expect(await grantedOf(db, template)).toEqual({
      modules: new Set(NEW_MODULES),
      permissions: new Set(wildcards(NEW_MODULES)),
      unique: true,
    });

    // 遷移先建的模組由 seed 認得、補齊(同 key 只有一筆)
    const seeded = await db
      .collection("modules")
      .find({ key: { $in: FARM_ASSOCIATIONS } })
      .toArray();
    expect(seeded).toHaveLength(FARM_ASSOCIATIONS.length);
    expect(
      seeded.find((row) => row.key === "dealers.farm-associations"),
    ).toMatchObject({ name: "農會", engine: "fixed", order: 6 });
    expect(
      await db
        .collection("permissions")
        .countDocuments({ key: { $in: wildcards(FARM_ASSOCIATIONS) } }),
    ).toBe(FARM_ASSOCIATIONS.length);

    // 再跑一次(不經 changelog 防重跑)也不會多
    const before = await db.collection("core_relationships").countDocuments();
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });
    await update(databaseUri);
    expect(await db.collection("core_relationships").countDocuments()).toBe(
      before,
    );
  }, 300_000);
});
