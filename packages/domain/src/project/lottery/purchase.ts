import { matchBookScan } from "./book-scan";
import {
  bookKeyOf,
  formatTicketNo,
  normalizeBookNo,
  parseTicketInput,
  parseTicketNos,
} from "./ticket-code";

/**
 * 進貨單(專案規格 8.2、8.3;正本 `docs/modules/project/purchasing.md`「進貨單」):api 的掛接點 / 點收 /
 * 收付登記與 admin 的新增頁、檢視頁共用的常數與純函式 —— 表單代號 / 欄位 key、明細存值 → 明細列、
 * 批購金額、應付、依遊戲分組、同單本號重複、點收刷條碼的比對、點收進度與「這一次」;整本 / 零散兩種列
 * (零散進貨:一列 = 一本裡連號的一段張號,金額 = 面額 × 張數 × 批購金額率)。
 */

/** 進貨單綁定的模組與表單代號(規格 2.1)。 */
export const PURCHASE_MODULE_KEY = "purchasing.purchase";
export const PURCHASE_FORM_KEY = "purchase";

/** 受管表單 `purchase` 的欄位 key(`seeds/project/revisions/purchase.r6.seed.ts`)。 */
export const PURCHASE_FIELD_KEYS = {
  /** 進貨分店(組織引用) */
  branch: "branch",
  /** 叫貨單單號(選填;同一家分店、待購買的叫貨單,例 `R-0042`) */
  requisition: "requisition",
  /** 批購甲類(引用 `lottery_dealer`,type = a、營業中) */
  dealer: "dealer",
  /** 本人批購(是 / 否) */
  selfPurchase: "self_purchase",
  /** 批購受託人(本人批購 = 否時必填;引用 `lottery_dealer_contact`) */
  trustee: "trustee",
  /** 批購日期 */
  purchaseDate: "purchase_date",
  /**
   * 扣款來源(r7 起;`bank` 銀行帳戶 / `vault` 進貨分店的小金庫;規格 8.2,使用者 2026-12-06 定)。
   * 沒有值(r6 以前的單)= 銀行帳戶
   */
  paymentSource: "payment_source",
  /** 扣款帳戶(引用 `lottery_bank_account`,使用中;扣款來源 = 銀行帳戶時才有) */
  account: "account",
  /** 備註 */
  note: "note",
  /** 明細 */
  lines: "lines",
  /** 明細子欄:遊戲(引用 `lottery_game`,販售中) */
  game: "game",
  /** 明細子欄:進貨方式 `whole` 整本 / `scattered` 零散(r6 起;舊版次的列沒有 = 整本) */
  mode: "mode",
  /** 明細子欄:本號(7 位存;輸入 6 位補 0) */
  bookNo: "book_no",
  /** 明細子欄:最後張號(整本 = 迄號;零散 = 這段最大的張號) */
  lastTicketNo: "last_ticket_no",
  /** 明細子欄:張號區段(零散列,例 `061-100`;整本列空白;r6 起) */
  ticketNos: "ticket_nos",
  /** 明細子欄:張數(整本 = 遊戲的整本張數,帶入;零散 = 這段的張數) */
  tickets: "tickets",
  /** 明細子欄:金額(整本 = 整本金額,帶入;零散 = 面額 × 張數) */
  bookPrice: "book_price",
  /** 明細子欄:批購金額率(整數 %;預設遊戲的值,可逐本改) */
  rate: "rate",
  /** 明細子欄:批購金額(列內公式 = 整本金額 × 批購金額率) */
  amount: "amount",
  /** 批購合計(計算欄) */
  purchaseTotal: "purchase_total",
  /** 扣款金額(計算欄 = 批購合計 − 兌獎折抵;這張單的應付) */
  deductedAmount: "deducted_amount",
  /** 兌獎(勾選這次拿去兌獎的兌獎紀錄;明細欄,r3 起) */
  redemptions: "redemptions",
  /** 兌獎子欄:兌獎紀錄(引用 `lottery_redemption`,店內持有) */
  redemption: "redemption",
  /** 兌獎子欄:中獎金額(帶入兌獎紀錄的金額) */
  prizeAmount: "prize_amount",
  /** 兌獎金額(計算欄 = 勾選的合計) */
  redemptionTotal: "redemption_total",
  /** 兌獎折抵(計算欄 = 兌獎金額與批購合計取較小者) */
  redemptionOffset: "redemption_offset",
  /** 兌獎剩餘(計算欄 = 兌獎金額 − 兌獎折抵) */
  redemptionRemainder: "redemption_remainder",
} as const;

/** 進貨單勾選的一筆兌獎紀錄(存值正規化後)。 */
export interface PurchaseRedemptionValue {
  rowId: string | null;
  redemptionId: string;
  prizeAmount: number;
}

/** 進貨單的權限(表單四條 + 頁內 `settle`;規格 3.2)。 */
export const PURCHASE_PERMISSIONS = {
  view: `${PURCHASE_MODULE_KEY}.view`,
  create: `${PURCHASE_MODULE_KEY}.create`,
  edit: `${PURCHASE_MODULE_KEY}.edit`,
  delete: `${PURCHASE_MODULE_KEY}.delete`,
  settle: `${PURCHASE_MODULE_KEY}.settle`,
} as const;

/** 收付機制登記的那一邊:總部(規格 9 表)。 */
export const PURCHASE_SETTLEMENT_SIDE = "hq";

/** 明細一列的進貨方式:整本 / 零散(只進一本裡的一段張號;r6 起)。 */
export const PURCHASE_MODE = {
  whole: "whole",
  scattered: "scattered",
} as const;
export type PurchaseMode = (typeof PURCHASE_MODE)[keyof typeof PURCHASE_MODE];

/** 明細的一列(存值正規化後)。 */
export interface PurchaseLineValue {
  rowId: string;
  gameId: string;
  /** 進貨方式;舊版次的列(沒有這個子欄)= 整本。 */
  mode: PurchaseMode;
  /** 7 位本號;格式不對 → null(送出時擋)。 */
  bookNo: string | null;
  lastTicketNo: number;
  /** 零散列的張號(3 位、排序去重);整本列 = 空陣列;零散列看不懂的區段 = 空陣列(送出時擋)。 */
  ticketNos: string[];
  tickets: number;
  bookPrice: number;
  rate: number;
  amount: number;
}

/** 扣款來源(規格 8.2):銀行帳戶 / 進貨分店的小金庫。 */
export const PURCHASE_PAYMENT_SOURCE = {
  bank: "bank",
  vault: "vault",
} as const;

export type PurchasePaymentSource =
  (typeof PURCHASE_PAYMENT_SOURCE)[keyof typeof PURCHASE_PAYMENT_SOURCE];

/** 單頭(引用欄取 id)。 */
export interface PurchaseHeader {
  branchId: string | null;
  /** 叫貨單單號(去空白);沒填 = null。 */
  requisitionNo: string | null;
  dealerId: string | null;
  selfPurchase: boolean;
  trusteeId: string | null;
  purchaseDate: Date | null;
  /** 扣款來源;沒有值(r6 以前)或看不懂 = 銀行帳戶。 */
  paymentSource: PurchasePaymentSource;
  /** 扣款帳戶;扣款來源 = 小金庫時一律 null(欄位隱藏時留下的舊值不算)。 */
  accountId: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 引用欄的存值(`{ id, label }` 或 id 字串)→ id。 */
function idOf(value: unknown): string | null {
  if (typeof value === "string" && value !== "") {
    return value;
  }
  if (isRecord(value) && typeof value.id === "string" && value.id !== "") {
    return value.id;
  }
  return null;
}

function textOf(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function numberOf(value: unknown): number {
  const number =
    typeof value === "number" ? value : Number(value ?? Number.NaN);
  return Number.isFinite(number) ? number : 0;
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Date) {
    return value;
  }
  if (typeof value !== "string" || value === "") {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 批購金額 = 整本金額 × 批購金額率(整數 %),四捨五入到元。 */
export function purchaseAmountOf(bookPrice: number, rate: number): number {
  return Math.round((bookPrice * rate) / 100);
}

/** 明細存值 → 明細列:沒有 rowId 或沒有遊戲的列略過;本號 6 位補 0、格式不對 → null。 */
export function purchaseLinesOf(
  values: Record<string, unknown>,
): PurchaseLineValue[] {
  const rows = values[PURCHASE_FIELD_KEYS.lines];
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.flatMap((row): PurchaseLineValue[] => {
    if (!isRecord(row) || typeof row.rowId !== "string") {
      return [];
    }
    const gameId = idOf(row[PURCHASE_FIELD_KEYS.game]);
    if (gameId === null) {
      return [];
    }
    const rawBookNo = row[PURCHASE_FIELD_KEYS.bookNo];
    const mode =
      row[PURCHASE_FIELD_KEYS.mode] === PURCHASE_MODE.scattered
        ? PURCHASE_MODE.scattered
        : PURCHASE_MODE.whole;
    const rawTicketNos = row[PURCHASE_FIELD_KEYS.ticketNos];
    return [
      {
        rowId: row.rowId,
        gameId,
        mode,
        bookNo:
          typeof rawBookNo === "string" ? normalizeBookNo(rawBookNo) : null,
        lastTicketNo: numberOf(row[PURCHASE_FIELD_KEYS.lastTicketNo]),
        ticketNos:
          mode === PURCHASE_MODE.scattered && typeof rawTicketNos === "string"
            ? (parseTicketNos(rawTicketNos) ?? [])
            : [],
        tickets: numberOf(row[PURCHASE_FIELD_KEYS.tickets]),
        bookPrice: numberOf(row[PURCHASE_FIELD_KEYS.bookPrice]),
        rate: numberOf(row[PURCHASE_FIELD_KEYS.rate]),
        amount: numberOf(row[PURCHASE_FIELD_KEYS.amount]),
      },
    ];
  });
}

/** 單頭的值。 */
export function purchaseHeaderOf(
  values: Record<string, unknown>,
): PurchaseHeader {
  const paymentSource =
    values[PURCHASE_FIELD_KEYS.paymentSource] === PURCHASE_PAYMENT_SOURCE.vault
      ? PURCHASE_PAYMENT_SOURCE.vault
      : PURCHASE_PAYMENT_SOURCE.bank;
  return {
    branchId: idOf(values[PURCHASE_FIELD_KEYS.branch]),
    requisitionNo: textOf(values[PURCHASE_FIELD_KEYS.requisition]),
    dealerId: idOf(values[PURCHASE_FIELD_KEYS.dealer]),
    selfPurchase: values[PURCHASE_FIELD_KEYS.selfPurchase] === true,
    trusteeId: idOf(values[PURCHASE_FIELD_KEYS.trustee]),
    purchaseDate: dateOf(values[PURCHASE_FIELD_KEYS.purchaseDate]),
    paymentSource,
    accountId:
      paymentSource === PURCHASE_PAYMENT_SOURCE.vault
        ? null
        : idOf(values[PURCHASE_FIELD_KEYS.account]),
  };
}

/**
 * 這張單的應付(扣款金額,規格 8.2「合計」):讀計算欄 `deducted_amount`(批購合計 − 兌獎折抵);
 * 沒有時用批購合計(明細批購金額加總)。最少 0。
 */
export function purchasePayableOf(values: Record<string, unknown>): number {
  const amount =
    storedNumberOf(values[PURCHASE_FIELD_KEYS.deductedAmount]) ??
    purchaseLinesOf(values).reduce((sum, line) => sum + line.amount, 0);
  return Math.max(0, Math.round(amount));
}

/** 計算欄的存值:數字,或表單引擎存的十進位字串(`"60000"`);空 / 看不懂 → null。 */
function storedNumberOf(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** 同一個遊戲一組(組標題列顯示小計;順序照第一次出現)。 */
export interface PurchaseLineGroup<T extends PurchaseLineValue> {
  gameId: string;
  rows: T[];
  subtotal: number;
}

export function groupPurchaseLines<T extends PurchaseLineValue>(
  lines: readonly T[],
): PurchaseLineGroup<T>[] {
  const groups = new Map<string, PurchaseLineGroup<T>>();
  for (const line of lines) {
    const group = groups.get(line.gameId) ?? {
      gameId: line.gameId,
      rows: [],
      subtotal: 0,
    };
    group.rows.push(line);
    group.subtotal += line.amount;
    groups.set(line.gameId, group);
  }
  return [...groups.values()];
}

/**
 * 同一張單裡重複的本編號(遊戲代號 + 本號);`gameCodeOf` 找不到代號的列不比。同一本可以有好幾列零散
 * (不同段張號,例:中間有跳號分段刷),張號重疊才算重複;整本列和同一本的任何一列都算重複。
 */
export function duplicateBookKeysOf(
  lines: readonly PurchaseLineValue[],
  gameCodeOf: (gameId: string) => string | undefined,
): string[] {
  const seen = new Map<string, { whole: boolean; ticketNos: Set<string> }>();
  const duplicates = new Set<string>();
  for (const line of lines) {
    const gameCode = gameCodeOf(line.gameId);
    if (gameCode === undefined || line.bookNo === null) {
      continue;
    }
    const key = bookKeyOf(gameCode, line.bookNo);
    const before = seen.get(key);
    const whole = line.mode === PURCHASE_MODE.whole;
    if (
      before !== undefined &&
      (whole ||
        before.whole ||
        line.ticketNos.some((no) => before.ticketNos.has(no)))
    ) {
      duplicates.add(key);
    }
    const entry = before ?? { whole: false, ticketNos: new Set<string>() };
    entry.whole ||= whole;
    for (const no of line.ticketNos) {
      entry.ticketNos.add(no);
    }
    seen.set(key, entry);
  }
  return [...duplicates];
}

/**
 * 一段張號是不是連號(零散列一列 = 一段;中間有跳號或不連號請分段刷)。張號要已排序去重(`parseTicketNos`)。
 */
export function isContiguousTicketNos(ticketNos: readonly string[]): boolean {
  return ticketNos.every(
    (no, index) =>
      index === 0 || Number(no) === Number(ticketNos[index - 1]) + 1,
  );
}

/** 零散列這段的頭尾(張號數字);沒有張號 = null。 */
export function scatteredEndsOf(
  line: Pick<PurchaseLineValue, "ticketNos">,
): { first: number; last: number } | null {
  const first = line.ticketNos.at(0);
  const last = line.ticketNos.at(-1);
  return first === undefined || last === undefined
    ? null
    : { first: Number(first), last: Number(last) };
}

/**
 * 零散列和遊戲相符(規格 8.2 零散進貨):有張號、連號一段、張號 ≤ 999、張數 = 這段的張數、
 * 金額 = 面額 × 張數、最後張號 = 這段最大的張號。符合 → null;不符 → 原因(給錯誤訊息)。
 */
export type ScatteredLineProblem =
  | "no_tickets"
  | "not_contiguous"
  | "tickets_mismatch"
  | "amount_mismatch"
  | "last_ticket_mismatch";

export function scatteredLineProblemOf(
  line: PurchaseLineValue,
  game: { unitPrice: number },
): ScatteredLineProblem | null {
  const ends = scatteredEndsOf(line);
  if (ends === null || ends.last > 999) {
    return "no_tickets";
  }
  if (!isContiguousTicketNos(line.ticketNos)) {
    return "not_contiguous";
  }
  if (line.tickets !== line.ticketNos.length) {
    return "tickets_mismatch";
  }
  if (line.bookPrice !== game.unitPrice * line.ticketNos.length) {
    return "amount_mismatch";
  }
  return line.lastTicketNo === ends.last ? null : "last_ticket_mismatch";
}

/** 零散列的張號區段文字(存值;`061-100`、單張 `071`)。 */
export function scatteredTicketNosText(first: number, last: number): string {
  const [low, high] = first <= last ? [first, last] : [last, first];
  return low === high
    ? formatTicketNo(low)
    : `${formatTicketNo(low)}-${formatTicketNo(high)}`;
}

/** 點收刷條碼的比對結果(規格 8.2「點收一本」)。 */
export type ReceiveScanResult =
  | { kind: "invalid" }
  | { kind: "match"; row: PurchaseLineValue }
  | { kind: "already_received"; row: PurchaseLineValue }
  /**
   * 刷到的張號和單上不同 → 擋下「請退回更正」:整本 = 刷到的不是單上的最後張號;零散 = 刷到的張不在單上
   * 這本的任何一段(`row` = 這本第一個還沒點收的列)
   */
  | { kind: "last_ticket_mismatch"; row: PurchaseLineValue }
  /** 零散列刷了這段的一端:等另一端(先刷哪端都可以;`otherEnd` = 還要刷的那一端) */
  | {
      kind: "scattered_end";
      row: PurchaseLineValue;
      ticketNo: number;
      otherEnd: number;
    }
  /** 零散列刷到這段中間的張:請刷這段的頭尾兩張 */
  | { kind: "scattered_not_end"; row: PurchaseLineValue }
  /** 正面的碼對到單上好幾款遊戲同本號 → 擋下,請刷背面編號或選遊戲(`gameIds` = 對到的遊戲) */
  | { kind: "ambiguous_game"; gameIds: string[] }
  /** 單上沒有這本(再查是不是別家店的進貨單:送錯分店) */
  | { kind: "not_on_purchase"; bookNo: string; gameCode: string | null };

/** 零散列:刷到的張落在這本哪一列(列的張號包含它)。 */
function scatteredRowOf(
  rows: readonly PurchaseLineValue[],
  ticketNo: number,
): PurchaseLineValue | undefined {
  return rows.find((row) => {
    const ends = scatteredEndsOf(row);
    return ends !== null && ticketNo >= ends.first && ticketNo <= ends.last;
  });
}

/**
 * 刷到的碼(背面編號 / 正面編號 / 正面條碼)對這張單的明細(`matchBookScan`):背面編號有遊戲代號,遊戲 + 本號都要對;
 * 正面的碼沒有遊戲代號,用本號對 —— 有選遊戲(`pickedGameId`)只看那款遊戲;沒選而單上有好幾款遊戲同本號 →
 * `ambiguous_game`(不自動配第一筆)。
 *
 * - 整本列:刷的是這本的**最後一張**,張號要等於單上的最後張號
 * - 零散列(Figma PU-06-2):刷這段的頭尾兩張,先刷哪張都可以;只有一張的段刷那一張就完成。`pairRaw` = 先刷的
 *   那一端(畫面記著);兩端都對 → `match`,只刷一端 → `scattered_end`(等另一端),刷到段中間 → `scattered_not_end`,
 *   不在單上任何一段 → `last_ticket_mismatch`(請退回更正)
 */
export function matchReceiveScan(
  lines: readonly PurchaseLineValue[],
  receivedRowIds: ReadonlySet<string>,
  raw: string,
  gameCodeOf: (gameId: string) => string | undefined,
  pickedGameId: string | null = null,
  pairRaw: string | null = null,
): ReceiveScanResult {
  const parsed = parseTicketInput(raw);
  if (parsed === null) {
    return { kind: "invalid" };
  }
  const gameCode = parsed.gameCode ?? null;
  const matched = matchBookScan(
    lines,
    { gameCode, bookNo: parsed.bookNo },
    (line) => ({
      gameId: line.gameId,
      gameCode: gameCodeOf(line.gameId),
      bookNo: line.bookNo,
    }),
    pickedGameId,
  );
  if (matched.kind === "ambiguous_game") {
    return matched;
  }
  const rows = matched.kind === "matched" ? matched.items : [];
  const whole = rows.find((line) => line.mode === PURCHASE_MODE.whole);
  const ticketNo = Number(parsed.ticketNo);
  const scanned = { bookNo: parsed.bookNo, gameCode };
  if (whole !== undefined || rows.length === 0) {
    return matchWholeScan(whole ?? rows[0], receivedRowIds, ticketNo, scanned);
  }
  const row = scatteredRowOf(rows, ticketNo);
  if (row === undefined) {
    return outsideScatteredScan(rows, receivedRowIds, scanned);
  }
  if (receivedRowIds.has(row.rowId)) {
    return { kind: "already_received", row };
  }
  return matchScatteredEnds(row, ticketNo, {
    ...scanned,
    pair: pairRaw === null ? null : parseTicketInput(pairRaw),
  });
}

interface ScannedBook {
  bookNo: string;
  gameCode: string | null;
}

function matchWholeScan(
  row: PurchaseLineValue | undefined,
  receivedRowIds: ReadonlySet<string>,
  ticketNo: number,
  scanned: ScannedBook,
): ReceiveScanResult {
  if (row === undefined) {
    return { kind: "not_on_purchase", ...scanned };
  }
  if (receivedRowIds.has(row.rowId)) {
    return { kind: "already_received", row };
  }
  return ticketNo === row.lastTicketNo
    ? { kind: "match", row }
    : { kind: "last_ticket_mismatch", row };
}

/** 刷到的張不在這本任何一段零散裡:還有沒點收的段 → 張號不對(請退回更正),全點收了 → 已點收 */
function outsideScatteredScan(
  rows: readonly PurchaseLineValue[],
  receivedRowIds: ReadonlySet<string>,
  scanned: ScannedBook,
): ReceiveScanResult {
  const open = rows.find((line) => !receivedRowIds.has(line.rowId));
  if (open !== undefined) {
    return { kind: "last_ticket_mismatch", row: open };
  }
  const first = rows[0];
  return first === undefined
    ? { kind: "not_on_purchase", ...scanned }
    : { kind: "already_received", row: first };
}

function matchScatteredEnds(
  row: PurchaseLineValue,
  ticketNo: number,
  scanned: ScannedBook & { pair: ReturnType<typeof parseTicketInput> },
): ReceiveScanResult {
  const ends = scatteredEndsOf(row);
  if (ends === null) {
    return { kind: "last_ticket_mismatch", row };
  }
  if (ends.first === ends.last) {
    return { kind: "match", row };
  }
  if (ticketNo !== ends.first && ticketNo !== ends.last) {
    return { kind: "scattered_not_end", row };
  }
  const otherEnd = ticketNo === ends.first ? ends.last : ends.first;
  const { pair } = scanned;
  if (pair === null) {
    return { kind: "scattered_end", row, ticketNo, otherEnd };
  }
  const pairGame = pair.gameCode ?? null;
  const sameBook =
    pair.bookNo === scanned.bookNo &&
    (pairGame === null ||
      scanned.gameCode === null ||
      pairGame === scanned.gameCode);
  return sameBook && Number(pair.ticketNo) === otherEnd
    ? { kind: "match", row }
    : { kind: "scattered_end", row, ticketNo, otherEnd };
}

/**
 * 點收進度與「這一次」:這一次 = 上次按 [完成這次點收](或開始點收)之後點收的列。進度以「列」計(整本一列、
 * 零散一段一列),畫面另分開寫「整本 X / M、零散 Y 張」(P14)。
 */
export interface ReceivingSummary<T extends PurchaseLineValue> {
  thisTime: T[];
  notArrived: T[];
  receivedCount: number;
  totalCount: number;
  /** 整本列:已點收 / 全部。 */
  wholeReceivedCount: number;
  wholeTotalCount: number;
  /** 零散列:已點收的張數 / 全部張數(沒有零散列 = 0 / 0)。 */
  scatteredReceivedTickets: number;
  scatteredTotalTickets: number;
}

export function receivingSummaryOf<T extends PurchaseLineValue>(
  lines: readonly T[],
  receivedRowIds: ReadonlySet<string>,
  thisTimeRowIds: ReadonlySet<string>,
): ReceivingSummary<T> {
  return {
    thisTime: lines.filter(
      (line) =>
        thisTimeRowIds.has(line.rowId) && receivedRowIds.has(line.rowId),
    ),
    notArrived: lines.filter((line) => !receivedRowIds.has(line.rowId)),
    receivedCount: lines.filter((line) => receivedRowIds.has(line.rowId))
      .length,
    totalCount: lines.length,
    wholeReceivedCount: lines.filter(
      (line) =>
        line.mode === PURCHASE_MODE.whole && receivedRowIds.has(line.rowId),
    ).length,
    wholeTotalCount: lines.filter((line) => line.mode === PURCHASE_MODE.whole)
      .length,
    scatteredReceivedTickets: lines
      .filter(
        (line) =>
          line.mode === PURCHASE_MODE.scattered &&
          receivedRowIds.has(line.rowId),
      )
      .reduce((sum, line) => sum + line.tickets, 0),
    scatteredTotalTickets: lines
      .filter((line) => line.mode === PURCHASE_MODE.scattered)
      .reduce((sum, line) => sum + line.tickets, 0),
  };
}

/** 勾選的兌獎紀錄(`redemptions` 存值 → 列;沒有兌獎紀錄 id 的列略過、同一筆只算一次)。 */
export function purchaseRedemptionsOf(
  values: Record<string, unknown>,
): PurchaseRedemptionValue[] {
  const rows = values[PURCHASE_FIELD_KEYS.redemptions];
  if (!Array.isArray(rows)) {
    return [];
  }
  const seen = new Set<string>();
  return rows.flatMap((row): PurchaseRedemptionValue[] => {
    if (!isRecord(row)) {
      return [];
    }
    const redemptionId = idOf(row[PURCHASE_FIELD_KEYS.redemption]);
    if (redemptionId === null || seen.has(redemptionId)) {
      return [];
    }
    seen.add(redemptionId);
    return [
      {
        rowId: typeof row.rowId === "string" ? row.rowId : null,
        redemptionId,
        prizeAmount: numberOf(row[PURCHASE_FIELD_KEYS.prizeAmount]),
      },
    ];
  });
}

/** 兌獎剩餘(計算欄 `redemption_remainder`;沒有時 0)。送出後 > 0 → 記銀行「兌獎入帳」。 */
export function purchaseRedemptionRemainderOf(
  values: Record<string, unknown>,
): number {
  const stored = storedNumberOf(
    values[PURCHASE_FIELD_KEYS.redemptionRemainder],
  );
  return stored === null ? 0 : Math.max(0, Math.round(stored));
}
