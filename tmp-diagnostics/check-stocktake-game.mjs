// 唯讀診斷:某家店某個遊戲在一段時間內的盤點單、班次、交班結帳與逐張事件。只讀,不寫入任何資料。
// 在 scratch-lot repo 根目錄執行:
//   MONGODB_URI="..." node check-stocktake-game.mjs --tenant=大家贏 --store=財滿貫 --game=5142 --from=2026-12-23T00:00:00+08:00
// 查:
//   A. 期間內這家店的班次(收銀點、開班 / 交班時間與人、交班結帳 id)與交班結帳(盤點方式、盤點單 id、跳過原因)
//   B. 期間內這家店的盤點單:狀態、類型、送出 / 核准人與時間;這個遊戲的每一組(系統張數、實際張數、重數紀錄、
//      算售出張數與 refId、待查、異常),以及這個遊戲各本在 lines(逐本盤)的紀錄
//   C. 期間內這個遊戲在這家店的每一筆事件(逐張:時間、人、類型、本號、張號、前後狀態位置、金額、來源、班次),
//      並標出售出事件的 refId 對到哪張盤點單
//   D. 這個遊戲目前逐本 × 狀態 × 位置的張數與張號清單;期間開始那一刻逐本在各位置的未售張數(由事件往回推)

import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "apps/db-migrator/package.json"));
const { MongoClient } = require("mongodb");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const i = a.indexOf("=");
    return i < 0 ? [a.replace(/^--/, ""), true] : [a.slice(0, i).replace(/^--/, ""), a.slice(i + 1)];
  }),
);
const TENANT = String(args.tenant ?? "").trim();
const STORE = String(args.store ?? "").trim();
const GAME = String(args.game ?? "").trim();
const FROM = new Date(String(args.from ?? ""));
if (!process.env.MONGODB_URI) throw new Error("缺 MONGODB_URI");
if (!TENANT || !STORE || !GAME || Number.isNaN(FROM.getTime())) {
  throw new Error("缺 --tenant --store --game(代號或名稱) --from(ISO 時間)");
}

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db();
console.log(`資料庫:${db.databaseName}(唯讀診斷)`);
const c = (n) => db.collection(n);
const tw = (d) => (d ? new Date(d).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "-");

const roots = await c("orgs").find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await c("orgs").findOne({ parentId: { $in: roots.map((r) => r._id) }, name: TENANT });
if (!tenant) throw new Error(`找不到租戶 ${TENANT}`);
const subtree = await c("orgs").find({ $or: [{ _id: tenant._id }, { ancestors: tenant._id }] }).project({ name: 1, deletedAt: 1 }).toArray();
const stores = subtree.filter((o) => String(o.name).includes(STORE) && !o.deletedAt);
if (stores.length !== 1) throw new Error(`分店 ${STORE} 符合 ${stores.length} 個`);
const store = stores[0];
const game = await c("lottery_games").findOne({ tenantId: tenant._id, $or: [{ gameCode: GAME }, { name: { $regex: GAME } }] });
if (!game) throw new Error(`找不到遊戲 ${GAME}`);
console.log(`租戶 ${tenant.name} 分店 ${store.name} 遊戲 ${game.gameCode} ${game.name} 單價 ${game.unitPrice} 期間 ${tw(FROM)} 起`);

const points = await c("lottery_cash_points").find({ orgId: store._id }).toArray();
const pointName = new Map(points.map((p) => [String(p._id), p.name]));
const pn = (id) => (id ? (pointName.get(String(id)) ?? String(id)) : "-");
const userCache = new Map();
const who = async (id) => {
  if (!id) return "系統";
  const k = String(id);
  if (!userCache.has(k)) {
    const u = await c("users").findOne({ _id: id }, { projection: { name: 1, account: 1 } });
    userCache.set(k, u ? (u.name ?? u.account) : `${k}(查無)`);
  }
  return userCache.get(k);
};
const bookDocs = await c("lottery_books").find({ tenantId: tenant._id, gameId: game._id }).project({ bookNo: 1 }).toArray();
const bookNo = new Map(bookDocs.map((b) => [String(b._id), b.bookNo]));
const bn = (id) => bookNo.get(String(id)) ?? String(id);

// ---- A. 班次與交班結帳 ----
console.log("\n=== A. 班次(期間內有開著或開班的)===");
const shifts = await c("lottery_shifts")
  .find({ orgId: store._id, $or: [{ openedAt: { $gte: FROM } }, { closedAt: { $gte: FROM } }, { closedAt: null }] })
  .sort({ openedAt: 1 })
  .toArray();
for (const s of shifts) {
  console.log(
    `班 ${s._id} ${pn(s.cashPointId)} 開班 ${tw(s.openedAt)} ${await who(s.openedBy)} 交班 ${tw(s.closedAt)} 結帳單 ${s.checkoutId ?? "-"}${s.deletedAt ? " (已刪除)" : ""}`,
  );
}
console.log("\n=== A2. 交班 / 日結結帳單 ===");
const checkouts = await c("lottery_checkouts").find({ orgId: store._id, createdAt: { $gte: FROM } }).sort({ createdAt: 1 }).toArray();
for (const k of checkouts) {
  console.log(
    `結帳單 ${k._id} 類型 ${k.type} 狀態 ${k.status} ${pn(k.cashPointId)} 班 ${k.shiftId ?? "-"} 建立 ${tw(k.createdAt)} 建立者 ${await who(k.createdBy)} 盤點方式 ${k.stocktakeMode} 盤點單 ${k.stocktakeId ?? "-"} 跳過原因 ${k.skipReasonKey ?? "-"}${k.skipReasonNote ? `(${k.skipReasonNote})` : ""}`,
  );
}

// ---- B. 盤點單 ----
console.log("\n=== B. 盤點單(期間內開始或送出的)===");
const takes = await c("lottery_stocktakes")
  .find({ orgId: store._id, $or: [{ startedAt: { $gte: FROM } }, { submittedAt: { $gte: FROM } }] })
  .sort({ startedAt: 1 })
  .toArray();
const refToTake = new Map();
for (const t of takes) {
  console.log(
    `\n盤點單 ${t._id} 類型 ${t.type} 用途 ${t.purpose} 制度 ${t.countMode} 狀態 ${t.status} 範圍 ${t.scopeCashPointId ? pn(t.scopeCashPointId) : "全店"}`,
  );
  console.log(
    `  開始 ${tw(t.startedAt)} 送出 ${tw(t.submittedAt)} ${await who(t.submittedBy)} 第一次送出 ${tw(t.firstSubmittedAt)} 核准 ${tw(t.confirmedAt)} ${await who(t.confirmedBy)} 結束 ${tw(t.closedAt)}`,
  );
  for (const a of t.attempts ?? []) console.log(`  送出紀錄:${JSON.stringify(a)}`);
  console.log(`  摘要:${JSON.stringify(t.summary)}`);
  for (const l of t.countLines ?? []) {
    for (const r of l.saleRefIds ?? []) refToTake.set(String(r), String(t._id));
    if (String(l.gameId) !== String(game._id)) continue;
    console.log(
      `  [組] ${l.gameCode} @ ${pn(l.cashPointId)} 開始數 ${tw(l.countedAt)} 系統張數 ${l.systemCount} 實際張數 ${l.presentCount} 重數前輸入 ${JSON.stringify(l.recounts)} 算售出 ${l.saleCount}(refId ${(l.saleRefIds ?? []).join(",") || "-"}) 待查 ${l.investigateCount} 異常 ${l.flaggedCount} 差異列 ${(l.diffs ?? []).length}`,
    );
  }
  for (const g of t.uncountedGroups ?? []) {
    if (String(g.gameId) === String(game._id)) console.log(`  [還沒數的組] ${JSON.stringify(g)}`);
  }
  for (const l of t.lines ?? []) {
    if (!bookNo.has(String(l.bookId))) continue;
    console.log(
      `  [逐本] 本 ${l.bookNo} @ ${l.cashPointId ? pn(l.cashPointId) : "庫存"} 盤到 ${tw(l.countedAt)} 系統 ${l.systemCount} 實盤 ${(l.presentTicketNos ?? []).length} 張 差異 ${(l.diffs ?? []).length}`,
    );
  }
  for (const u of t.uncountedBooks ?? []) {
    if (bookNo.has(String(u.bookId))) console.log(`  [還沒盤的本] ${JSON.stringify(u)}`);
  }
}

// ---- C. 逐張事件 ----
console.log("\n=== C. 期間內這個遊戲在這家店的每一筆事件(逐張)===");
const evs = await c("lottery_ticket_events")
  .find({ gameId: game._id, at: { $gte: FROM }, $or: [{ orgId: store._id }, { "from.orgId": store._id }] })
  .sort({ at: 1, eventId: 1 })
  .toArray();
const tix = await c("lottery_tickets").find({ _id: { $in: evs.map((e) => e.ticketId) } }).project({ ticketNo: 1 }).toArray();
const tno = new Map(tix.map((t) => [String(t._id), t.ticketNo]));
const place = (s) => (s ? `${s.status}/${s.locationKind === "counter" ? pn(s.cashPointId) : s.locationKind}${s.unmatched ? "/未對號" : ""}` : "(無)");
const typeCount = new Map();
for (const e of evs) {
  typeCount.set(e.type, (typeCount.get(e.type) ?? 0) + 1);
  const take = e.refId ? refToTake.get(String(e.refId)) : undefined;
  console.log(
    `${tw(e.at)} ${await who(e.by)} ${e.type} 本 ${bn(e.bookId)} 張 ${tno.get(String(e.ticketId))} ${place(e.from)} → ${place(e.to)}${e.amount ? ` 金額 ${e.amount}` : ""}${e.refType ? ` 來源 ${e.refType}:${e.refId}` : ""}${take ? ` (盤點單 ${take})` : ""}${e.shiftId ? ` 班 ${e.shiftId}` : ""}${e.postCloseOf ? " 事後更正" : ""}`,
  );
}
console.log(`事件合計:${[...typeCount].map(([k, v]) => `${k} ${v}`).join("、") || "(無)"}`);

// ---- D. 現況與期間開始時 ----
console.log("\n=== D1. 這個遊戲目前在這家店逐本 × 狀態 × 位置 ===");
const now = await c("lottery_tickets")
  .aggregate([
    { $match: { orgId: store._id, gameId: game._id } },
    { $group: { _id: { b: "$bookId", s: "$status", k: "$location.kind", p: "$location.cashPointId", u: "$unmatched" }, nos: { $push: "$ticketNo" } } },
    { $sort: { "_id.b": 1, "_id.s": 1 } },
  ])
  .toArray();
const totals = new Map();
for (const r of now) {
  const k = r._id;
  const label = `${k.s}/${k.k === "counter" ? pn(k.p) : k.k}`;
  totals.set(label, (totals.get(label) ?? 0) + r.nos.length);
  console.log(`本 ${bn(k.b)} ${label}${k.u ? "/未對號" : ""} ${r.nos.length} 張:${r.nos.sort().join(" ")}`);
}
console.log(`合計:${[...totals].map(([k, v]) => `${k} ${v}`).join("、")}`);

console.log("\n=== D2. 期間開始那一刻逐本未售張數(現況扣回期間內事件)===");
// 每張的狀態:從現況開始,期間內事件由新到舊把 to 換回 from
const state = new Map();
const cur = await c("lottery_tickets")
  .find({ gameId: game._id, _id: { $in: [...new Set([...evs.map((e) => e.ticketId)])] } })
  .project({ status: 1, location: 1, orgId: 1, bookId: 1 })
  .toArray();
for (const t of cur) state.set(String(t._id), { status: t.status, locationKind: t.location.kind, cashPointId: t.location.cashPointId, orgId: t.orgId, bookId: t.bookId });
for (const e of [...evs].reverse()) {
  const s = state.get(String(e.ticketId));
  if (s && e.from) Object.assign(s, { status: e.from.status, locationKind: e.from.locationKind, cashPointId: e.from.cashPointId, orgId: e.from.orgId });
}
const untouched = await c("lottery_tickets")
  .aggregate([
    { $match: { orgId: store._id, gameId: game._id, _id: { $nin: cur.map((t) => t._id) }, status: "unsold" } },
    { $group: { _id: { b: "$bookId", k: "$location.kind", p: "$location.cashPointId" }, n: { $sum: 1 } } },
  ])
  .toArray();
const start = new Map();
for (const s of state.values()) {
  if (String(s.orgId) !== String(store._id) || s.status !== "unsold") continue;
  const key = `本 ${bn(s.bookId)} ${s.locationKind === "counter" ? pn(s.cashPointId) : s.locationKind}`;
  start.set(key, (start.get(key) ?? 0) + 1);
}
for (const u of untouched) {
  const key = `本 ${bn(u._id.b)} ${u._id.k === "counter" ? pn(u._id.p) : u._id.k}`;
  start.set(key, (start.get(key) ?? 0) + u.n);
}
let sum = 0;
for (const [k, v] of [...start].sort()) {
  console.log(`${k} 未售 ${v} 張`);
  if (!k.endsWith("stock")) sum += v;
}
console.log(`期間開始時檯面未售合計 ${sum} 張`);

await client.close();
