// 唯讀診斷:某家店拆本後「張數不見」是怎麼回事。只讀,不寫入任何資料。
// 在 scratch-lot repo 根目錄執行:
//   MONGODB_URI="..." node check-split-history.mjs --tenant=大家贏 --store=財滿貫
// 可選:--days=7(往回查幾天,預設 7)、--game=遊戲代號或名稱的一部分(例 --game=霸)、--book=本號(只看某一本,不限天數)
// 查四件事:
//   1. 這家店目前的盤點制度(編號店 / 張數店 / 轉換中)與收銀點
//   2. 這段期間這家店所有張數異動(拆本、收回、移櫃、售出、待查、對號、調貨…):誰、幾點、哪個遊戲、幾張幾本、從哪到哪
//      以及每個遊戲目前在各收銀點 / 庫存的未售張數(跨本合計)
//   3. 每一本涉及的本:遊戲每本張數、本的張號範圍、目前每張的狀態 × 位置分布
//   4. 每一本從進貨 / 期初建檔到現在的完整事件時間軸(同一秒、同一人、同一種動作合併成一列,列出張數與張號範圍)
//   另外列出這段期間這家店的「依張數標記售出」彙總,方便對照

import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "apps/db-migrator/package.json"));
const { MongoClient } = require("mongodb");

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? true];
  }),
);
const TENANT = typeof args.tenant === "string" ? args.tenant.trim() : "";
const STORE = typeof args.store === "string" ? args.store.trim() : "";
const DAYS = Number(args.days ?? 7);
const GAME = typeof args.game === "string" ? args.game.trim() : "";
const BOOK = typeof args.book === "string" ? args.book.trim() : "";
if (!process.env.MONGODB_URI) throw new Error("缺 MONGODB_URI");
if (!TENANT || !STORE) throw new Error("缺 --tenant=租戶名稱 --store=分店名稱");

const client = new MongoClient(process.env.MONGODB_URI);
await client.connect();
const db = client.db();
console.log(`資料庫:${db.databaseName}(唯讀診斷)`);

const orgs = db.collection("orgs");
const users = db.collection("users");
const games = db.collection("lottery_games");
const books = db.collection("lottery_books");
const tickets = db.collection("lottery_tickets");
const events = db.collection("lottery_ticket_events");
const points = db.collection("lottery_cash_points");
const modes = db.collection("lottery_store_count_modes");

const tw = (d) =>
  d ? new Date(d).toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false }) : "-";

// ---- 租戶與分店 ----
const roots = await orgs.find({ parentId: null }).project({ _id: 1 }).toArray();
const tenant = await orgs.findOne({ parentId: { $in: roots.map((r) => r._id) }, name: TENANT });
if (!tenant) {
  console.log(`找不到租戶「${TENANT}」`);
  await client.close();
  process.exit(1);
}
const subtree = await orgs
  .find({ $or: [{ _id: tenant._id }, { ancestors: tenant._id }] })
  .project({ name: 1, deletedAt: 1 })
  .toArray();
const orgName = new Map(subtree.map((o) => [String(o._id), o.name]));
const storeCandidates = subtree.filter((o) => String(o.name).includes(STORE) && !o.deletedAt);
if (storeCandidates.length !== 1) {
  console.log(`分店「${STORE}」符合 ${storeCandidates.length} 個:${storeCandidates.map((o) => o.name).join("、")}`);
  await client.close();
  process.exit(1);
}
const store = storeCandidates[0];
console.log(`\n租戶:${tenant.name} 分店:${store.name}(${store._id})`);

// ---- 1. 盤點制度與收銀點 ----
const mode = await modes.findOne({ orgId: store._id });
console.log(`盤點制度:${mode?.mode ?? "(沒有紀錄 = 編號店)"} since ${tw(mode?.since)}`);
for (const h of mode?.history ?? []) console.log(`  歷程:${JSON.stringify(h)}`);
const pointDocs = await points.find({ orgId: store._id }).toArray();
const pointName = new Map(pointDocs.map((p) => [String(p._id), `${p.name}${p.enabled === false ? "(停用)" : ""}`]));
console.log(`收銀點:${pointDocs.map((p) => pointName.get(String(p._id))).join("、") || "(無)"}`);

const userName = new Map();
const nameOf = async (id) => {
  if (!id) return "系統";
  const key = String(id);
  if (!userName.has(key)) {
    const u = await users.findOne({ _id: id }, { projection: { name: 1, account: 1 } });
    userName.set(key, u ? (u.name ?? u.account ?? key) : `${key}(查無此人)`);
  }
  return userName.get(key);
};
const placeOf = (snap) => {
  if (!snap) return "(無)";
  const where =
    snap.locationKind === "counter"
      ? `檯面:${pointName.get(String(snap.cashPointId)) ?? snap.cashPointId}`
      : snap.locationKind === "stock"
        ? "庫存"
        : snap.locationKind;
  const org = String(snap.orgId) === String(store._id) ? "" : `@${orgName.get(String(snap.orgId)) ?? snap.orgId}`;
  return `${snap.status}/${where}${snap.unmatched ? "/未對號" : ""}${org}`;
};

// ---- 2. 找要看的本 ----
const since = new Date(Date.now() - DAYS * 86400_000);
let bookIds;
if (BOOK) {
  const q = { tenantId: tenant._id, bookNo: { $regex: BOOK.replace(/[^0-9A-Za-z]/g, "") } };
  if (GAME) q.gameCode = GAME;
  const found = await books.find(q).project({ _id: 1 }).toArray();
  bookIds = found.map((b) => b._id);
  console.log(`\n依本號「${BOOK}」找到 ${bookIds.length} 本`);
} else {
  // 遊戲篩選:--game 可給代號或名稱的一部分(例:--game=霸)
  let gameIds = null;
  if (GAME) {
    const gs = await games
      .find({ tenantId: tenant._id, $or: [{ gameCode: GAME }, { name: { $regex: GAME } }] })
      .project({ _id: 1, gameCode: 1, name: 1 })
      .toArray();
    gameIds = gs.map((g) => g._id);
    console.log(`遊戲篩選「${GAME}」:${gs.map((g) => `${g.gameCode} ${g.name}`).join("、") || "(找不到)"}`);
  }
  const winQ = { orgId: store._id, at: { $gte: since } };
  const fromQ = { "from.orgId": store._id, at: { $gte: since } };
  if (gameIds) {
    winQ.gameId = { $in: gameIds };
    fromQ.gameId = { $in: gameIds };
  }

  // 每個遊戲 × 動作 × 人 × 收銀點的彙總(看「同一遊戲跨多本」的合計)
  const summary = await events
    .aggregate([
      { $match: { $or: [winQ, fromQ] } },
      {
        $group: {
          _id: { game: "$gameId", type: "$type", at: "$at", by: "$by", fk: "$from.locationKind", fc: "$from.cashPointId", ts: "$to.status", tk: "$to.locationKind", tc: "$to.cashPointId", ref: "$refType" },
          n: { $sum: 1 },
          books: { $addToSet: "$bookId" },
        },
      },
      { $sort: { "_id.at": 1 } },
    ])
    .toArray();
  console.log(`\n=== 最近 ${DAYS} 天這家店的所有張數異動(同一秒同一人同一動作合併;${summary.length} 列)===`);
  const gameLabel = new Map();
  const labelOfGame = async (id) => {
    const key = String(id);
    if (!gameLabel.has(key)) {
      const g = await games.findOne({ _id: id }, { projection: { gameCode: 1, name: 1 } });
      gameLabel.set(key, g ? `${g.gameCode} ${g.name}` : key);
    }
    return gameLabel.get(key);
  };
  const ids = new Map();
  for (const r of summary) {
    const k = r._id;
    const fromTxt = k.fk === "counter" ? `檯面:${pointName.get(String(k.fc)) ?? k.fc}` : (k.fk ?? "(無)");
    const toTxt = `${k.ts}/${k.tk === "counter" ? `檯面:${pointName.get(String(k.tc)) ?? k.tc}` : k.tk}`;
    console.log(
      `${tw(k.at)} ${await nameOf(k.by)} ${await labelOfGame(k.game)} ${k.type} ×${r.n}(${r.books.length} 本) ${fromTxt} → ${toTxt}${k.ref ? ` 來源=${k.ref}` : ""}`,
    );
    if (["open", "recall", "move", "investigate", "lose", "skip", "scrap"].includes(k.type) || gameIds) {
      for (const b of r.books) ids.set(String(b), b);
    }
  }

  // 每個遊戲目前在這家店的分布(跨本合計)
  const gameDist = await tickets
    .aggregate([
      { $match: { orgId: store._id, ...(gameIds ? { gameId: { $in: gameIds } } : {}), status: { $in: ["unsold", "investigating"] } } },
      { $group: { _id: { game: "$gameId", status: "$status", kind: "$location.kind", cp: "$location.cashPointId" }, n: { $sum: 1 }, books: { $addToSet: "$bookId" } } },
      { $sort: { "_id.game": 1 } },
    ])
    .toArray();
  console.log("\n=== 目前這家店每個遊戲的未售 / 待查張數(跨本合計)===");
  for (const d of gameDist) {
    const k = d._id;
    console.log(
      `${await labelOfGame(k.game)} ${k.status} ${k.kind === "counter" ? `檯面:${pointName.get(String(k.cp)) ?? k.cp}` : k.kind} ${d.n} 張(${d.books.length} 本)`,
    );
  }
  bookIds = [...ids.values()];
  console.log(`\n下面逐本列出時間軸的本:${bookIds.length} 本(有拆本 / 收回 / 移櫃 / 待查 / 跳號 / 報廢的本;有 --game 時是該遊戲所有有異動的本)`);
}

// ---- 3 + 4. 每一本 ----
for (const bookId of bookIds) {
  const book = await books.findOne({ _id: bookId });
  const game = await games.findOne({ _id: book.gameId });
  console.log(`\n\n######## ${book.gameCode} ${game?.name ?? ""} 本號 ${book.bookNo} (${book._id}) ########`);
  console.log(
    `遊戲每本張數 ${game?.ticketsPerBook} 單價 ${game?.unitPrice};本:張號 ${book.firstTicketNo}~${book.lastTicketNo} 標準張數 ${book.standardTickets} 狀態 ${book.status} 來源 ${book.source} 第一次拆 ${tw(book.firstOpenedAt)} 待標註跳號 ${JSON.stringify(book.skippedTicketNos ?? [])} 目前計數 ${JSON.stringify(book.ticketCounts ?? {})}`,
  );
  const dist = await tickets
    .aggregate([
      { $match: { bookId } },
      {
        $group: {
          _id: {
            org: "$orgId",
            status: "$status",
            kind: "$location.kind",
            cp: "$location.cashPointId",
            unmatched: "$unmatched",
            locked: { $ne: ["$lockedBy", null] },
            deleted: { $ne: [{ $ifNull: ["$deletedAt", null] }, null] },
          },
          n: { $sum: 1 },
          min: { $min: "$ticketNo" },
          max: { $max: "$ticketNo" },
        },
      },
      { $sort: { "_id.status": 1 } },
    ])
    .toArray();
  console.log("目前每張分布:");
  for (const d of dist) {
    const k = d._id;
    console.log(
      `  ${orgName.get(String(k.org)) ?? k.org} ${k.status} ${k.kind}${k.cp ? ":" + (pointName.get(String(k.cp)) ?? k.cp) : ""}${k.unmatched ? " 未對號" : ""}${k.locked ? " 鎖定" : ""}${k.deleted ? " 已刪除" : ""} → ${d.n} 張(${d.min}~${d.max})`,
    );
  }
  const rows = await events
    .aggregate([
      { $match: { bookId } },
      {
        $group: {
          _id: {
            at: "$at",
            by: "$by",
            type: "$type",
            from: { s: "$from.status", k: "$from.locationKind", c: "$from.cashPointId", o: "$from.orgId", u: "$from.unmatched" },
            to: { s: "$to.status", k: "$to.locationKind", c: "$to.cashPointId", o: "$to.orgId", u: "$to.unmatched" },
            refType: "$refType",
            reason: "$reasonKey",
            note: "$reasonNote",
            shiftId: "$shiftId",
          },
          n: { $sum: 1 },
          amount: { $sum: "$amount" },
          min: { $min: "$eventId" },
          ids: { $push: "$ticketId" },
        },
      },
      { $sort: { "_id.at": 1 } },
    ])
    .toArray();
  console.log(`事件時間軸(${rows.length} 列):`);
  for (const r of rows) {
    const k = r._id;
    const nos = await tickets
      .find({ _id: { $in: r.ids } })
      .project({ ticketNo: 1 })
      .toArray();
    const sorted = nos.map((t) => t.ticketNo).sort();
    const range = sorted.length ? `${sorted[0]}~${sorted[sorted.length - 1]}` : "";
    console.log(
      `  ${tw(k.at)} ${await nameOf(k.by)} ${k.type} ×${r.n} [${range}] ${placeOf(k.from.s ? { status: k.from.s, locationKind: k.from.k, cashPointId: k.from.c, orgId: k.from.o, unmatched: k.from.u } : null)} → ${placeOf({ status: k.to.s, locationKind: k.to.k, cashPointId: k.to.c, orgId: k.to.o, unmatched: k.to.u })}${r.amount ? ` 金額 ${r.amount}` : ""}${k.refType ? ` 來源=${k.refType}` : ""}${k.reason ? ` 原因=${k.reason}` : ""}${k.note ? `(${k.note})` : ""}${k.shiftId ? ` 班=${k.shiftId}` : ""}`,
    );
  }
}

// ---- 對照:這段期間這家店的依張數標記售出 ----
const countSales = await events
  .aggregate([
    { $match: { orgId: store._id, type: "sale", refType: "count_sale", at: { $gte: since } } },
    { $group: { _id: { at: "$at", by: "$by", game: "$gameId", cp: "$cashPointId", reason: "$reasonKey" }, n: { $sum: 1 } } },
    { $sort: { "_id.at": 1 } },
  ])
  .toArray();
console.log(`\n=== 最近 ${DAYS} 天依張數標記售出(${countSales.length} 次)===`);
for (const s of countSales) {
  const g = await games.findOne({ _id: s._id.game }, { projection: { gameCode: 1, name: 1 } });
  console.log(
    `${tw(s._id.at)} ${await nameOf(s._id.by)} ${g?.gameCode} ${g?.name} ${pointName.get(String(s._id.cp)) ?? s._id.cp} ${s.n} 張 原因=${s._id.reason}`,
  );
}

await client.close();
