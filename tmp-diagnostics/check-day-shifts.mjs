// 唯讀診斷:某家店某一天(台北時間)的班次、交班 / 日結結帳單、盤點單與盤點中登記。只讀,不寫入任何資料。
// 在 scratch-lot repo 根目錄執行:
//   MONGODB_URI="..." node check-day-shifts.mjs --tenant=大家贏 --store=財滿貫 --date=2026-12-27
import { createRequire } from "node:module";
import path from "node:path";
const require = createRequire(path.join(process.cwd(), "apps/db-migrator/package.json"));
const { MongoClient } = require("mongodb");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const i = a.indexOf("="); return [a.slice(2, i), a.slice(i + 1)]; }));
if (!process.env.MONGODB_URI) throw new Error("缺 MONGODB_URI");
const FROM = new Date(`${args.date}T00:00:00+08:00`);
const TO = new Date(FROM.getTime() + 86400000);
const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db();
const c = (n) => db.collection(n);
const tw = (d) => (d ? new Date(d).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "-");
const inDay = (d) => d && new Date(d) >= FROM && new Date(d) < TO;
console.log(`資料庫:${db.databaseName}(唯讀) 期間 ${tw(FROM)} ~ ${tw(TO)}`);
const roots = await c("orgs").find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await c("orgs").findOne({ parentId: { $in: roots.map((r) => r._id) }, name: args.tenant });
if (!tenant) throw new Error("找不到租戶");
const stores = await c("orgs").find({ ancestors: tenant._id, name: { $regex: args.store }, deletedAt: null }).toArray();
if (stores.length !== 1) throw new Error(`分店符合 ${stores.length} 個`);
const store = stores[0];
const points = new Map((await c("lottery_cash_points").find({ orgId: store._id }).toArray()).map((p) => [String(p._id), p.name]));
const pn = (id) => (id ? points.get(String(id)) ?? String(id) : "-");
const uc = new Map();
const who = async (id) => { if (!id) return "-"; const k = String(id); if (!uc.has(k)) { const u = await c("users").findOne({ _id: id }, { projection: { name: 1, account: 1 } }); uc.set(k, u ? u.name ?? u.account : k); } return uc.get(k); };

console.log(`\n分店 ${store.name}`);
console.log("\n=== 1. 這天有開著的班(開班在這天之前且當時沒交班也列)===");
const shifts = await c("lottery_shifts").find({ orgId: store._id, openedAt: { $lt: TO }, $or: [{ closedAt: null }, { closedAt: { $gte: FROM } }] }).sort({ openedAt: 1 }).toArray();
for (const s of shifts) console.log(`班 ${s._id} ${pn(s.cashPointId)} 開班 ${tw(s.openedAt)} ${await who(s.openedBy)} | 交班 ${tw(s.closedAt)} ${s.closedAt ? await who(s.closedBy) : ""} ${inDay(s.closedAt) ? "← 這天交班" : ""} 結帳單 ${s.checkoutId ?? "-"}${s.deletedAt ? " (已刪除)" : ""}`);

console.log("\n=== 2. 這天建立或更新的交班 / 日結結帳單 ===");
const cks = await c("lottery_checkouts").find({ orgId: store._id, $or: [{ createdAt: { $gte: FROM, $lt: TO } }, { updatedAt: { $gte: FROM, $lt: TO } }] }).sort({ createdAt: 1 }).toArray();
if (!cks.length) console.log("(沒有)");
for (const k of cks) console.log(`結帳單 ${k._id} 類型 ${k.type} 狀態 ${k.status} ${pn(k.cashPointId)} 班 ${k.shiftId ?? "-"} 建立 ${tw(k.createdAt)} ${await who(k.createdBy)} 更新 ${tw(k.updatedAt)} 盤點方式 ${k.stocktakeMode} 盤點單 ${k.stocktakeId ?? "-"} 跳過原因 ${k.skipReasonKey ?? "-"}${k.skipReasonNote ? `(${k.skipReasonNote})` : ""}`);

console.log("\n=== 3. 這天開始、送出、核准或結束的盤點單 ===");
const r = { $gte: FROM, $lt: TO };
const takes = await c("lottery_stocktakes").find({ orgId: store._id, $or: [{ startedAt: r }, { submittedAt: r }, { confirmedAt: r }, { closedAt: r }, { createdAt: r }] }).sort({ startedAt: 1 }).toArray();
if (!takes.length) console.log("(沒有)");
for (const t of takes) {
  console.log(`盤點單 ${t._id} 單號 ${t.code ?? t.no ?? "-"} 類型 ${t.type} 用途 ${t.purpose ?? "-"} 制度 ${t.countMode} 狀態 ${t.status} 範圍 ${t.scopeCashPointId ? pn(t.scopeCashPointId) : "全店"}`);
  console.log(`  開始 ${tw(t.startedAt)} 送出 ${tw(t.submittedAt)} ${await who(t.submittedBy)} 核准 ${tw(t.confirmedAt)} ${await who(t.confirmedBy)} 結束 ${tw(t.closedAt)} 摘要 ${JSON.stringify(t.summary)}`);
}

console.log("\n=== 4. 盤點中登記(進行中、未送出的盤點)===");
const rec = await c("lottery_store_count_modes").findOne({ orgId: store._id });
const ss = (rec?.stocktakeSessions ?? []).filter((s) => inDay(s.startedAt) || inDay(s.lastActiveAt) || inDay(s.endedAt));
if (!ss.length) console.log("(這天沒有)");
for (const s of ss) {
  let n = "-"; try { const d = JSON.parse(s.draft ?? "null"); n = d ? `${(d.countLines ?? []).length} 組` : "無進度"; } catch {}
  console.log(`登記 ${s.sessionId} 類型 ${s.type} ${await who(s.by)} 開始 ${tw(s.startedAt)} 最後操作 ${tw(s.lastActiveAt)} 位置 ${(s.cashPointIds ?? []).map((id) => (id ? pn(id) : "庫存")).join("、")} 結束 ${tw(s.endedAt)} ${s.endedBy ? await who(s.endedBy) : ""} 進度 ${n}`);
}
console.log("\n=== 5. 最近一次交班與盤點單(不限這天)===");
const lastShift = await c("lottery_shifts").find({ orgId: store._id, closedAt: { $ne: null } }).sort({ closedAt: -1 }).limit(1).toArray();
for (const s of lastShift) console.log(`最近交班:${pn(s.cashPointId)} 開班 ${tw(s.openedAt)} 交班 ${tw(s.closedAt)} ${await who(s.closedBy)}`);
const lastTake = await c("lottery_stocktakes").find({ orgId: store._id }).sort({ startedAt: -1 }).limit(1).toArray();
for (const t of lastTake) console.log(`最近盤點單:類型 ${t.type} 狀態 ${t.status} 開始 ${tw(t.startedAt)} 送出 ${tw(t.submittedAt)}`);
await client.close();
