/**
 * data:既有的兌獎紀錄補上票號鎖(客戶回饋 2026-12 B7 / M-3)。
 *
 * 票號鎖(`lottery_ticket_locks`)讓同一張刮刮樂在整個租戶只能被兌一次(店面兌獎與銀未兌共用)。上線前登記的
 * 兌獎沒有鎖,銀未兌就擋不到它們:這裡對每一筆**還沒撤銷**的兌獎紀錄補一筆鎖(來源 = 兌獎,`sourceId` = 那筆
 * 兌獎紀錄,歸屬分店 = 兌獎的分店)。已撤銷的不補(撤銷 = 可以重新登記)。
 *
 * 先建好兩個索引(與 api schema 相同:部分唯一 `(tenantId, gameCode, bookNo, ticketNo)` 只限還鎖著的、
 * `(tenantId, sourceId)`),再逐批 upsert。
 *
 * 冪等:以「同一張還鎖著的」為條件 upsert(`$setOnInsert`),已經有鎖(重跑、或上線後新兌獎寫的)就不動;
 * `down` 不做事(鎖只是補上應有的狀態)。
 */

const LOCKS = "lottery_ticket_locks";
const REDEMPTIONS = "lottery_redemptions";
const BATCH = 500;

/** 一筆兌獎紀錄 → 補鎖的 upsert(同一張還鎖著的已經有就不動)。 */
function upsertOf(row, now) {
  return {
    updateOne: {
      filter: {
        tenantId: row.tenantId ?? null,
        gameCode: row.gameCode,
        bookNo: row.bookNo,
        ticketNo: row.ticketNo,
        releasedAt: null,
        deletedAt: null,
      },
      update: {
        $setOnInsert: {
          orgId: row.orgId,
          source: "redemption",
          sourceId: row._id,
          moduleKey: "store",
          createdBy: null,
          updatedBy: null,
          createdAt: row.createdAt ?? now,
          updatedAt: now,
        },
      },
      upsert: true,
    },
  };
}

/**
 * @param db {import('mongodb').Db}
 * @returns {Promise<void>}
 */
export const up = async (db) => {
  const locks = db.collection(LOCKS);
  await locks.createIndex(
    { tenantId: 1, gameCode: 1, bookNo: 1, ticketNo: 1 },
    {
      unique: true,
      partialFilterExpression: {
        releasedAt: { $type: "null" },
        deletedAt: { $type: "null" },
      },
    },
  );
  await locks.createIndex({ tenantId: 1, sourceId: 1 });
  const now = new Date();
  const cursor = db.collection(REDEMPTIONS).find(
    { revokedAt: null, deletedAt: null },
    {
      projection: {
        tenantId: 1,
        orgId: 1,
        gameCode: 1,
        bookNo: 1,
        ticketNo: 1,
        createdAt: 1,
      },
    },
  );
  let batch = [];
  for await (const row of cursor) {
    batch.push(upsertOf(row, now));
    if (batch.length >= BATCH) {
      await locks.bulkWrite(batch, { ordered: false });
      batch = [];
    }
  }
  if (batch.length > 0) {
    await locks.bulkWrite(batch, { ordered: false });
  }
};

export const down = async () => {};
