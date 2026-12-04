import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Db, MongoClient, ObjectId } from "mongodb";

import {
  SEED_ENTRY,
  TestMongo,
  startEntry,
} from "../../test/support/update-harness";

const MIGRATION = "20261205130000_data_opening-page-role-grants.js";

const PAGE = "inventory.opening-page";
const NEW_PERMISSIONS = [`${PAGE}.*`, "inventory.opening"];

const mongo = new TestMongo("db-migrator-opening-page-grants");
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
      .find({ _id: { $in: ids }, key: PAGE })
      .toArray(),
    db
      .collection("permissions")
      .find({ _id: { $in: ids }, key: { $in: NEW_PERMISSIONS } })
      .toArray(),
  ]);
  return {
    modules: new Set(modules.map((item) => item.key as string)),
    permissions: new Set(permissions.map((item) => item.key as string)),
    unique: new Set(ids.map(String)).size === ids.length,
  };
}

describe("遷移:已開通的租戶補上期初建檔頁的權限(期初建檔規格)", () => {
  it("總部管理詳情頁模組 + `*`、店長模組 + `inventory.opening`;沒綁庫存管理、店員、租戶管理員副本與不屬於組織的不動;重跑不變", async () => {
    const databaseUri = mongo.uri("grants");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);

    // 回到上線前:沒有期初建檔頁模組與這兩條權限、這支遷移還沒跑過
    const pageId = await idOf(db, "modules", PAGE);
    const permissions = await db
      .collection("permissions")
      .find({ key: { $in: NEW_PERMISSIONS } })
      .toArray();
    await db.collection("core_relationships").deleteMany({
      secondId: { $in: [pageId, ...permissions.map((row) => row._id)] },
    });
    await db
      .collection("permissions")
      .deleteMany({ key: { $in: NEW_PERMISSIONS } });
    await db.collection("modules").deleteMany({ _id: pageId });
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });

    const tenant = new ObjectId();
    const inventory = ["inventory", "inventory.book-page"];
    const admin = await insertRole(db, {
      name: "租戶管理員",
      settings: { templateKey: "tenant-admin" },
      owner: tenant,
      modules: inventory,
    });
    const hq = await insertRole(db, {
      name: "總部管理",
      owner: tenant,
      modules: inventory,
    });
    const manager = await insertRole(db, {
      name: "店長",
      owner: tenant,
      modules: inventory,
    });
    const clerk = await insertRole(db, {
      name: "店員",
      owner: tenant,
      modules: inventory,
    });
    // 店長沒綁庫存管理:不補
    const managerWithoutInventory = await insertRole(db, {
      name: "店長",
      owner: new ObjectId(),
      modules: ["store"],
    });
    // 不屬於任何組織的同名角色不動
    const unowned = await insertRole(db, {
      name: "總部管理",
      modules: inventory,
    });

    await update(databaseUri);

    expect(await grantedOf(db, hq)).toEqual({
      modules: new Set([PAGE]),
      permissions: new Set([`${PAGE}.*`]),
      unique: true,
    });
    expect(await grantedOf(db, manager)).toEqual({
      modules: new Set([PAGE]),
      permissions: new Set(["inventory.opening"]),
      unique: true,
    });
    for (const role of [admin, clerk, managerWithoutInventory, unowned]) {
      expect(await grantedOf(db, role)).toEqual({
        modules: new Set(),
        permissions: new Set(),
        unique: true,
      });
    }
    // 遷移先建的模組與權限由 seed 認得、補齊(同 key 只有一筆)
    expect(await db.collection("modules").countDocuments({ key: PAGE })).toBe(
      1,
    );
    expect(await db.collection("modules").findOne({ key: PAGE })).toMatchObject(
      { name: "期初建檔", engine: "fixed", order: 2 },
    );
    for (const key of NEW_PERMISSIONS) {
      expect(await db.collection("permissions").countDocuments({ key })).toBe(
        1,
      );
    }

    // 再跑一次(不經 changelog 防重跑)也不會多
    const before = await db.collection("core_relationships").countDocuments();
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });
    await update(databaseUri);
    expect(await db.collection("core_relationships").countDocuments()).toBe(
      before,
    );
  }, 300_000);
});
