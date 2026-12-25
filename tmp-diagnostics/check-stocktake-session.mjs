// 唯讀診斷:某家店目前的「盤點中登記」與裡面存的盤點進度(張數盤點每組輸入的實際張數、重數、算售出)。只讀。
// 在 scratch-lot repo 根目錄執行:
//   MONGODB_URI="..." node check-stocktake-session.mjs --tenant=大家贏 --store=財滿貫 [--ref=算售出的 refId]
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
console.log(`資料庫:${db.databaseName}(唯讀診斷)`);
const roots = await c("orgs").find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await c("orgs").findOne({ parentId: { $in: roots.map((r) => r._id) }, name: args.tenant });
const store = await c("orgs").findOne({ ancestors: tenant._id, name: { $regex: args.store }, deletedAt: null });
const points = new Map((await c("lottery_cash_points").find({ orgId: store._id }).toArray()).map((p) => [String(p._id), p.name]));
const games = new Map((await c("lottery_games").find({ tenantId: tenant._id }).project({ gameCode: 1, name: 1 }).toArray()).map((g) => [String(g._id), `${g.gameCode} ${g.name}`]));
const who = async (id) => { if (!id) return "-"; const u = await c("users").findOne({ _id: id }, { projection: { name: 1, account: 1 } }); return u ? (u.name ?? u.account) : String(id); };
const rec = await c("lottery_store_count_modes").findOne({ orgId: store._id });
console.log(`分店 ${store.name};盤點中登記 ${rec?.stocktakeSessions?.length ?? 0} 筆;文件最後更新 ${tw(rec?.updatedAt)} version ${rec?.version}`);
for (const s of rec?.stocktakeSessions ?? []) {
  console.log(`\n登記 ${s.sessionId} 類型 ${s.type} 人 ${await who(s.by)} 開始 ${tw(s.startedAt)} 最後操作 ${tw(s.lastActiveAt)} 位置 ${(s.cashPointIds ?? []).map((id) => (id ? points.get(String(id)) : "庫存")).join("、")} 被結束 ${tw(s.endedAt)} ${await who(s.endedBy)}`);
  if (!s.draft) { console.log("  進度:沒有記錄"); continue; }
  let d; try { d = JSON.parse(s.draft); } catch { console.log("  進度無法解析"); continue; }
  console.log(`  進度:範圍 ${d.scopeCashPointId ? points.get(d.scopeCashPointId) : "全店"} 開始 ${tw(d.startedAt)} 逐本 ${(d.lines ?? []).length} 列 張數組 ${(d.countLines ?? []).length} 組`);
  for (const l of d.countLines ?? []) {
    console.log(`  [組] ${games.get(l.gameId) ?? l.gameId} @ ${points.get(l.cashPointId) ?? l.cashPointId} 開始數 ${tw(l.countedAt)} 實際張數 ${l.presentCount} 重數前輸入 ${JSON.stringify(l.recounts)} 算售出 ${l.saleCount} refId ${JSON.stringify(l.saleRefIds)} 待查 ${l.investigateCount} 異常 ${l.flagged}${args.ref && (l.saleRefIds ?? []).includes(args.ref) ? "  ← 就是這筆算售出" : ""}`);
  }
}
// 其他可能存盤點進度的地方:表單提交(盤點確認申請 / 結帳確認申請)裡含這個 refId 的
if (args.ref) {
  const subs = await c("form_submissions").find({ $text: { $search: args.ref } }).limit(5).toArray().catch(() => null);
  const raw = subs ?? (await c("form_submissions").find({ orgId: store._id, createdAt: { $gte: new Date("2026-12-23T00:00:00+08:00") } }).toArray());
  const hit = raw.filter((x) => JSON.stringify(x).includes(args.ref));
  console.log(`\n表單提交含 refId ${args.ref}:${hit.length} 筆`);
  for (const h of hit) console.log(`  提交 ${h._id} 狀態 ${h.status} 建立 ${tw(h.createdAt)} ${await who(h.createdBy)}`);
}
await client.close();
