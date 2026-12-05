import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { type Db, MongoClient } from "mongodb";

import {
  SEED_ENTRY,
  TestMongo,
  startEntry,
} from "../../test/support/update-harness";

const MIGRATION = "20261205140000_data_module-route-null-unset.js";

const mongo = new TestMongo("db-migrator-module-route-null");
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

describe(MIGRATION, () => {
  it("route 為 null 的模組改成沒有欄位;有值的不動;重跑不變", async () => {
    const databaseUri = mongo.uri("route-null");
    await update(databaseUri);
    const db = await openDatabase(databaseUri);
    const modules = db.collection("modules");

    await modules.updateOne(
      { key: "dealers.farm-associations" },
      { $set: { route: null } },
    );
    const before = await modules.findOne({
      key: "dealers.farm-associations.view-page",
    });
    await db.collection("changelog").deleteMany({ fileName: MIGRATION });
    await update(databaseUri);

    const container = await modules.findOne({
      key: "dealers.farm-associations",
    });
    expect(container).not.toBeNull();
    expect(container !== null && "route" in container).toBe(false);
    const page = await modules.findOne({
      key: "dealers.farm-associations.view-page",
    });
    expect(page?.route).toBe(before?.route);
    expect(page?.route).toBe("farm-association-view-page");
    expect(await modules.countDocuments({ route: { $type: "null" } })).toBe(0);

    await db.collection("changelog").deleteMany({ fileName: MIGRATION });
    await update(databaseUri);
    expect(await modules.countDocuments({ route: { $type: "null" } })).toBe(0);
    const pageAfterRerun = await modules.findOne({
      key: "dealers.farm-associations.view-page",
    });
    expect(pageAfterRerun?.route).toBe("farm-association-view-page");
  }, 180_000);
});
