// 唯讀診斷:某家店一段時間內的調貨單(進貨管理 調貨)、調貨相關事件、目前被單據鎖住的張。只讀。
//   MONGODB_URI="..." node check-transfers.mjs --tenant=大家贏 --store=財滿貫 --from=2026-12-21T00:00:00+08:00
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.join(process.cwd(), "apps/db-migrator/package.json"));
const { MongoClient } = require("mongodb");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(2, i), a.slice(i + 1)]; }));
if (!process.env.MONGODB_URI) throw new Error("缺 MONGODB_URI");
const FROM = new Date(args.from);
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db();
const c = (n) => db.collection(n);
const tw = (d) => (d ? new Date(d).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "-");
console.log(`資料庫:${db.databaseName}(唯讀診斷)`);
const roots = await c("orgs").find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await c("orgs").findOne({ parentId: { $in: roots.map((r) => r._id) }, name: args.tenant });
const orgs = await c("orgs").find({ $or: [{ _id: tenant._id }, { ancestors: tenant._id }] }).project({ name: 1, deletedAt: 1 }).toArray();
const orgName = new Map(orgs.map((o) => [String(o._id), o.name]));
const store = orgs.find((o) => String(o.name).includes(args.store) && !o.deletedAt);
const sid = String(store._id);
const games = new Map((await c("lottery_games").find({ tenantId: tenant._id }).project({ gameCode: 1, name: 1 }).toArray()).map((g) => [String(g._id), `${g.gameCode} ${g.name}`]));
const books = new Map();
const bookNo = async (id) => { const k = String(id); if (!books.has(k)) { const b = await c("lottery_books").findOne({ _id: id }, { projection: { bookNo: 1 } }); books.set(k, b?.bookNo ?? k); } return books.get(k); };
const users = new Map();
const who = async (id) => { if (!id) return "系統"; const k = String(id); if (!users.has(k)) { const u = await c("users").findOne({ _id: id }, { projection: { name: 1, account: 1 } }); users.set(k, u ? (u.name ?? u.account) : k); } return users.get(k); };
const valuesText = (v) => { const s = JSON.stringify(v); return s.length > 1500 ? s.slice(0, 1500) + "…" : s; };

console.log(`分店 ${store.name}(${sid}) 期間 ${tw(FROM)} 起`);

// 1. 調貨單:formKey 含 transfer,期間內建立或更新,內容提到這家店
const subs = await c("form_submissions")
  .find({ formKey: { $regex: "transfer" }, $or: [{ createdAt: { $gte: FROM } }, { updatedAt: { $gte: FROM } }] })
  .sort({ createdAt: 1 })
  .toArray();
const mine = subs.filter((s) => JSON.stringify(s.values ?? {}).includes(sid) || String(s.orgId) === sid);
console.log(`\n=== 1. 調貨單(期間內建立或更新、和這家店有關;${mine.length} 張)===`);
for (const s of mine) {
  console.log(`\n單 ${s._id} formKey ${s.formKey} 單號 ${s.serialNo ?? s.summary?.title ?? "-"} 狀態 ${s.status} 建立 ${tw(s.createdAt)} ${await who(s.createdBy)} 更新 ${tw(s.updatedAt)} 建立時組織 ${orgName.get(String(s.orgId)) ?? s.orgId}`);
  for (const r of s.revisions ?? []) console.log(`  修訂 ${r.revision ?? ""} ${tw(r.at ?? r.createdAt)} ${JSON.stringify({ ...r, values: undefined }).slice(0, 300)}`);
  console.log(`  內容:${valuesText(s.values)}`);
}
// 審核流程實例 / 待辦
const wf = await c("workflow_instances").find({ submissionId: { $in: mine.map((s) => s._id) } }).toArray().catch(() => []);
for (const w of wf) console.log(`流程實例 ${w._id} 單 ${w.submissionId} 狀態 ${w.status} 關卡 ${JSON.stringify(w.currentStep ?? w.steps ?? "").slice(0, 400)}`);
const tasks = await c("workflow_tasks").find({ submissionId: { $in: mine.map((s) => s._id) } }).toArray().catch(() => []);
for (const t of tasks) console.log(`待辦 ${t._id} 單 ${t.submissionId} 狀態 ${t.status} 指派 ${JSON.stringify(t.assignees ?? t.assigneeIds ?? "").slice(0, 200)} 建立 ${tw(t.createdAt)} 完成 ${tw(t.completedAt)}`);

// 2. 調貨事件(調出 / 在途 / 調入),任何遊戲
const tev = await c("lottery_ticket_events")
  .aggregate([
    { $match: { at: { $gte: FROM }, type: { $in: ["transfer_out", "in_transit", "transfer_in"] }, $or: [{ orgId: store._id }, { "from.orgId": store._id }, { "to.orgId": store._id }] } },
    { $group: { _id: { at: "$at", by: "$by", type: "$type", game: "$gameId", book: "$bookId", fo: "$from.orgId", to: "$to.orgId", ref: "$refId" }, n: { $sum: 1 } } },
    { $sort: { "_id.at": 1 } },
  ])
  .toArray();
console.log(`\n=== 2. 期間內調貨事件(${tev.length} 列)===`);
for (const e of tev) {
  const k = e._id;
  console.log(`${tw(k.at)} ${await who(k.by)} ${k.type} ${games.get(String(k.game))} 本 ${await bookNo(k.book)} ×${e.n} ${orgName.get(String(k.fo))} → ${orgName.get(String(k.to))} 單 ${k.ref}`);
}

// 3. 目前被單據鎖住的張(這家店)
const locked = await c("lottery_tickets")
  .aggregate([
    { $match: { orgId: store._id, lockedBy: { $ne: null } } },
    { $group: { _id: { game: "$gameId", book: "$bookId", ref: "$lockedBy.refType", refId: "$lockedBy.refId", status: "$status", kind: "$location.kind" }, n: { $sum: 1 }, nos: { $push: "$ticketNo" } } },
  ])
  .toArray();
console.log(`\n=== 3. 目前被單據鎖住的張(${locked.length} 組)===`);
for (const l of locked) {
  const k = l._id;
  console.log(`${games.get(String(k.game))} 本 ${await bookNo(k.book)} 鎖 ${k.ref}:${k.refId} ${k.status}/${k.kind} ${l.n} 張:${l.nos.sort().join(" ")}`);
}

// 4. 期間內這家店的拆本 / 上檯面(任何遊戲)
const opens = await c("lottery_ticket_events")
  .aggregate([
    { $match: { orgId: store._id, type: "open", at: { $gte: FROM } } },
    { $group: { _id: { at: "$at", by: "$by", game: "$gameId", book: "$bookId", cp: "$to.cashPointId", ref: "$refType" }, n: { $sum: 1 } } },
    { $sort: { "_id.at": 1 } },
  ])
  .toArray();
console.log(`\n=== 4. 期間內拆本 / 上檯面(${opens.length} 列)===`);
for (const o of opens) {
  const k = o._id;
  console.log(`${tw(k.at)} ${await who(k.by)} ${games.get(String(k.game))} 本 ${await bookNo(k.book)} ×${o.n}${k.ref ? ` 來源 ${k.ref}` : ""}`);
}
await client.close();
