import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Db, MongoClient, ObjectId } from "mongodb";

import {
  SEED_ENTRY,
  TestMongo,
  startEntry,
} from "../../test/support/update-harness";

const MIGRATION = "20261206120000_data_store-manager-purchase-grants.js";

const P = "purchasing.purchase";
const NEW_MODULES = [`${P}.create-page`, `${P}.edit-page`];
const NEW_PERMISSIONS = [
  `${P}.create`,
  `${P}.edit`,
  `${P}.delete`,
  `${P}.create-page.*`,
  `${P}.edit-page.*`,
];

const mongo = new TestMongo("db-migrator-store-manager-purchase-grants");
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
      .find({ _id: { $in: ids }, key: { $in: NEW_MODULES } })
      .toArray(),
    db
      .collection("permissions")
      .find({
        _id: { $in: ids },
        key: { $in: [...NEW_PERMISSIONS, `${P}.settle`] },
      })
      .toArray(),
  ]);
  return {
    modules: new Set(modules.map((item) => item.key as string)),
    permissions: new Set(permissions.map((item) => item.key as string)),
    unique: new Set(ids.map(String)).size === ids.length,
  };
}

describe("遷移:已開通租戶的店長補上進貨單建單權限(使用者 2026-12-06 定,規格 8.2)", () => {
  it("有綁進貨單的店長補新增 / 編輯頁與 create / edit / delete,不給結算;總部管理、店員、沒綁進貨單、租戶管理員副本與不屬於組織的不動;重跑不變", async () => {
    const databaseUri = mongo.uri("grants");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });

    const tenant = new ObjectId();
    const purchase = ["purchasing", P, `${P}.view-page`];
    const manager = await insertRole(db, {
      name: "店長",
      owner: tenant,
      modules: purchase,
    });
    const hq = await insertRole(db, {
      name: "總部管理",
      owner: tenant,
      modules: purchase,
    });
    const clerk = await insertRole(db, {
      name: "店員",
      owner: tenant,
      modules: purchase,
    });
    const admin = await insertRole(db, {
      name: "店長",
      settings: { templateKey: "tenant-admin" },
      owner: tenant,
      modules: purchase,
    });
    // 店長沒綁進貨單:不補
    const managerWithoutPurchase = await insertRole(db, {
      name: "店長",
      owner: new ObjectId(),
      modules: ["store"],
    });
    // 不屬於任何組織的同名角色不動
    const unowned = await insertRole(db, { name: "店長", modules: purchase });

    await update(databaseUri);

    expect(await grantedOf(db, manager)).toEqual({
      modules: new Set(NEW_MODULES),
      permissions: new Set(NEW_PERMISSIONS),
      unique: true,
    });
    for (const role of [hq, clerk, admin, managerWithoutPurchase, unowned]) {
      expect(await grantedOf(db, role)).toEqual({
        modules: new Set(),
        permissions: new Set(),
        unique: true,
      });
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
