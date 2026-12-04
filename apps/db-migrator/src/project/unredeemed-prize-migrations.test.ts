import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Db, MongoClient, ObjectId } from "mongodb";

import {
  SEED_ENTRY,
  TestMongo,
  startEntry,
} from "../../test/support/update-harness";

const GRANTS_MIGRATION = "20261204140000_data_unredeemed-prize-role-grants.js";
const LOCKS_MIGRATION = "20261204130000_data_ticket-locks-from-redemptions.js";

const NEW_PERMISSIONS = [
  "accounts.view-unredeemed-prizes",
  "accounts.record-unredeemed-prize",
  "accounts.reverse-unredeemed-prize",
];

const mongo = new TestMongo("db-migrator-unredeemed-prize");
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
  if (role.owner !== undefined) {
    await db.collection("core_relationships").insertOne({
      type: "org_role",
      firstId: role.owner,
      secondId: roleId,
      thirdId: null,
    });
  }
  for (const key of role.modules) {
    await db.collection("core_relationships").insertOne({
      type: "role_module",
      firstId: roleId,
      secondId: await idOf(db, "modules", key),
      thirdId: null,
    });
  }
  return roleId;
}

async function grantedOf(db: Db, roleId: ObjectId): Promise<Set<string>> {
  const links = await db
    .collection("core_relationships")
    .find({ firstId: roleId, type: "role_permission" })
    .toArray();
  const permissions = await db
    .collection("permissions")
    .find({
      _id: { $in: links.map((link) => link.secondId as ObjectId) },
      key: { $in: NEW_PERMISSIONS },
    })
    .toArray();
  return new Set(permissions.map((item) => item.key as string));
}

describe("遷移:已開通的租戶補上銀未兌的權限(B8)", () => {
  it("店長補看 / 登記 / 沖正;總部管理(accounts.*)、租戶管理員副本、沒綁帳戶管理的店長不動;重跑不變", async () => {
    const databaseUri = mongo.uri("grants");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);

    // 回到上線前:沒有這三條權限、這支遷移還沒跑過
    const permissions = await db
      .collection("permissions")
      .find({ key: { $in: NEW_PERMISSIONS } })
      .toArray();
    await db.collection("core_relationships").deleteMany({
      secondId: { $in: permissions.map((row) => row._id) },
    });
    await db
      .collection("permissions")
      .deleteMany({ key: { $in: NEW_PERMISSIONS } });
    await db.collection("changelog").deleteMany({ fileName: GRANTS_MIGRATION });

    const tenant = new ObjectId();
    const both = ["accounts", "store"];
    const admin = await insertRole(db, {
      name: "租戶管理員",
      settings: { templateKey: "tenant-admin" },
      owner: tenant,
      modules: both,
    });
    const hq = await insertRole(db, {
      name: "總部管理",
      owner: tenant,
      modules: both,
    });
    const manager = await insertRole(db, {
      name: "店長",
      owner: tenant,
      modules: both,
    });
    const managerWithoutAccounts = await insertRole(db, {
      name: "店長",
      owner: new ObjectId(),
      modules: ["store"],
    });

    await update(databaseUri);

    expect(await grantedOf(db, manager)).toEqual(new Set(NEW_PERMISSIONS));
    for (const role of [admin, hq, managerWithoutAccounts]) {
      expect(await grantedOf(db, role)).toEqual(new Set());
    }
    // 遷移先建的權限由 seed 認得、補齊(同 key 只有一筆)
    for (const key of NEW_PERMISSIONS) {
      expect(await db.collection("permissions").countDocuments({ key })).toBe(
        1,
      );
    }

    const before = await db.collection("core_relationships").countDocuments();
    await db.collection("changelog").deleteMany({ fileName: GRANTS_MIGRATION });
    await update(databaseUri);
    expect(await db.collection("core_relationships").countDocuments()).toBe(
      before,
    );
  }, 300_000);
});

describe("遷移:既有的兌獎紀錄補上票號鎖(B7 / M-3)", () => {
  it("還沒撤銷的補一筆鎖(來源兌獎);已撤銷的不補;已經有鎖的不動;重跑不變", async () => {
    const databaseUri = mongo.uri("locks");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);
    await db.collection("changelog").deleteMany({ fileName: LOCKS_MIGRATION });

    const tenantId = new ObjectId();
    const orgId = new ObjectId();
    const ticket = (ticketNo: string) => ({
      tenantId,
      orgId,
      gameCode: "5164",
      bookNo: "0565270",
      ticketNo,
      createdAt: new Date("2026-11-01T00:00:00Z"),
      deletedAt: null,
    });
    const active = new ObjectId();
    const revoked = new ObjectId();
    const alreadyLocked = new ObjectId();
    await db.collection("lottery_redemptions").insertMany([
      { _id: active, ...ticket("001"), revokedAt: null },
      { _id: revoked, ...ticket("002"), revokedAt: new Date() },
      { _id: alreadyLocked, ...ticket("003"), revokedAt: null },
    ]);
    const existingLock = new ObjectId();
    await db.collection("lottery_ticket_locks").insertOne({
      _id: existingLock,
      tenantId,
      orgId,
      gameCode: "5164",
      bookNo: "0565270",
      ticketNo: "003",
      source: "redemption",
      sourceId: alreadyLocked,
      releasedAt: null,
      deletedAt: null,
    });

    await update(databaseUri);

    const locks = await db
      .collection("lottery_ticket_locks")
      .find({ tenantId })
      .sort({ ticketNo: 1 })
      .toArray();
    expect(
      locks.map((lock) => [
        String(lock.ticketNo),
        String(lock.source),
        String(lock.sourceId),
      ]),
    ).toEqual([
      ["001", "redemption", String(active)],
      ["003", "redemption", String(alreadyLocked)],
    ]);
    expect(locks[0]).toMatchObject({
      orgId,
      releasedAt: null,
      deletedAt: null,
      moduleKey: "store",
    });
    expect(String(locks[1]?._id)).toBe(String(existingLock));

    // 部分唯一索引已建:同一張還鎖著的不能有第二筆
    await expect(
      db.collection("lottery_ticket_locks").insertOne({
        tenantId,
        orgId,
        gameCode: "5164",
        bookNo: "0565270",
        ticketNo: "001",
        source: "unredeemed_prize",
        sourceId: new ObjectId(),
        releasedAt: null,
        deletedAt: null,
      }),
    ).rejects.toThrow(/duplicate key/);

    await db.collection("changelog").deleteMany({ fileName: LOCKS_MIGRATION });
    await update(databaseUri);
    expect(
      await db.collection("lottery_ticket_locks").countDocuments({ tenantId }),
    ).toBe(2);
  }, 300_000);
});
