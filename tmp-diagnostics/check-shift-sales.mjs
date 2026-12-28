// 唯讀診斷:某家店目前開著的班(或 --opened=開班日期 YYYY-MM-DD 那一班)的「本班已售」組成。只讀,不寫入。
// 本班已售 = 這一班 shiftId 的 sale + sale_stocktake − sale_undo(apps/api/src/project/lottery/store/shift-views.ts soldOf)
//   MONGODB_URI="..." node check-shift-sales.mjs --tenant=大家贏 --store=財滿貫 [--opened=2026-12-27]
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.join(process.cwd(), "apps/db-migrator/package.json"));
const { MongoClient } = require("mongodb");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(2, i), a.slice(i + 1)]; }));
if (!process.env.MONGODB_URI) throw new Error("缺 MONGODB_URI");
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db();
const c = (n) => db.collection(n);
const tw = (d) => (d ? new Date(d).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "-");
const roots = await c("orgs").find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await c("orgs").findOne({ parentId: { $in: roots.map((r) => r._id) }, name: args.tenant });
const stores = await c("orgs").find({ ancestors: tenant._id, name: { $regex: args.store }, deletedAt: null }).toArray();
if (stores.length !== 1) throw new Error(`分店符合 ${stores.length} 個`);
const store = stores[0];
const points = new Map((await c("lottery_cash_points").find({ orgId: store._id }).toArray()).map((p) => [String(p._id), p.name]));
const pn = (id) => (id ? points.get(String(id)) ?? String(id) : "-");
const uc = new Map();
const who = async (id) => { if (!id) return "-"; const k = String(id); if (!uc.has(k)) { const u = await c("users").findOne({ _id: id }, { projection: { name: 1, account: 1 } }); uc.set(k, u ? u.name ?? u.account : k); } return uc.get(k); };
const games = new Map((await c("lottery_games").find({ tenantId: tenant._id }).project({ gameCode: 1, name: 1 }).toArray()).map((g) => [String(g._id), `${g.gameCode} ${g.name}`]));
const q = { orgId: store._id, deletedAt: { $exists: false } };
let shifts;
if (args.opened) {
  const f = new Date(`${args.opened}T00:00:00+08:00`);
  shifts = await c("lottery_shifts").find({ orgId: store._id, openedAt: { $gte: f, $lt: new Date(f.getTime() + 86400000) } }).toArray();
} else shifts = await c("lottery_shifts").find({ orgId: store._id, closedAt: null }).toArray();
console.log(`資料庫:${db.databaseName}(唯讀) 分店 ${store.name}`);
for (const s of shifts) {
  console.log(`\n=== 班 ${s._id} ${pn(s.cashPointId)} 開班 ${tw(s.openedAt)} ${await who(s.openedBy)} 交班 ${tw(s.closedAt)}${s.deletedAt ? " (已刪除)" : ""} ===`);
  const evs = await c("lottery_ticket_events").find({ shiftId: s._id, type: { $in: ["sale", "sale_stocktake", "sale_undo"] } }).sort({ at: 1 }).toArray();
  const sign = (e) => (e.type === "sale_undo" ? -1 : 1);
  let n = 0, amt = 0;
  for (const e of evs) { n += sign(e) * (e.quantity ?? 1); amt += sign(e) * (e.amount ?? 0); }
  console.log(`本班已售(重算)= ${n} 張 / ${amt} 元,共 ${evs.length} 筆事件`);
  // 依類型 × 來源
  const g1 = new Map();
  for (const e of evs) { const k = `${e.type} refType=${e.refType ?? "-"} reason=${e.reasonKey ?? "-"}`; const v = g1.get(k) ?? { n: 0, a: 0 }; v.n += sign(e) * (e.quantity ?? 1); v.a += sign(e) * (e.amount ?? 0); g1.set(k, v); }
  console.log("\n-- 依類型 / 來源 --");
  for (const [k, v] of g1) console.log(`${k}: ${v.n} 張 / ${v.a} 元`);
  // 依 refId 分批(同一次操作)
  const g2 = new Map();
  for (const e of evs) { const k = `${e.type}|${e.refType ?? "-"}|${e.refId ?? e._id}`; const v = g2.get(k) ?? { n: 0, a: 0, first: e.at, last: e.at, by: e.actorId ?? e.createdBy ?? e.by, games: new Map(), point: e.to?.cashPointId ?? e.from?.cashPointId }; v.n += sign(e) * (e.quantity ?? 1); v.a += sign(e) * (e.amount ?? 0); v.last = e.at; const gk = games.get(String(e.gameId)) ?? String(e.gameId); v.games.set(gk, (v.games.get(gk) ?? 0) + sign(e) * (e.quantity ?? 1)); g2.set(k, v); }
  console.log("\n-- 每一次操作(同 refId 合併;一般刷條碼每張一筆)--");
  for (const [k, v] of g2) console.log(`${tw(v.first)}~${tw(v.last)} ${k.split("|").slice(0, 2).join(" ")} ${await who(v.by)} @${pn(v.point)} ${v.n} 張 / ${v.a} 元 [${[...v.games].map(([g, x]) => `${g}×${x}`).join("、")}]`);
  // 依遊戲
  const g3 = new Map();
  for (const e of evs) { const gk = games.get(String(e.gameId)) ?? String(e.gameId); const v = g3.get(gk) ?? { n: 0, a: 0 }; v.n += sign(e) * (e.quantity ?? 1); v.a += sign(e) * (e.amount ?? 0); g3.set(gk, v); }
  console.log("\n-- 依遊戲 --");
  for (const [k, v] of g3) console.log(`${k}: ${v.n} 張 / ${v.a} 元`);
  if (evs[0]) console.log(`\n(第一筆事件欄位名稱供核對:${Object.keys(evs[0]).join(",")})`);
}
await client.close();
