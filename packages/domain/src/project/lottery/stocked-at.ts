import { TICKET_EVENT_TYPE } from "./ticket-events";

/**
 * 入庫時間(詞彙表「入庫時間 / 已入庫天數」;專案規格 7.3):這本(在這家店的張)最早一次進到這家店的時間。
 * 只算進貨點收、調貨點收、期初建檔;調入只算「事件的分店 = 那張調貨單的收貨店」—— 作廢退回出貨店也寫調入,
 * 但分店是出貨店,不算。尋回換店、更正跳號換店不是這三種事件,也不算。
 */
export const STOCK_ENTRY_EVENT_TYPES = [
  TICKET_EVENT_TYPE.purchase,
  TICKET_EVENT_TYPE.transferIn,
  TICKET_EVENT_TYPE.opening,
] as const;

export interface StockEntryEvent {
  type: string;
  at: Date;
  /** 事件後張在哪家店 */
  toOrgId: string;
  /** 調入:那張調貨單的收貨店(讀不到 = null);其他事件不用 */
  transferReceiverOrgId?: string | null;
}

/** 這筆事件算不算「進到 `orgId` 這家店」。 */
export function isStockEntryInto(
  event: StockEntryEvent,
  orgId: string,
): boolean {
  if (event.toOrgId !== orgId) {
    return false;
  }
  if (event.type === TICKET_EVENT_TYPE.transferIn) {
    return event.transferReceiverOrgId === orgId;
  }
  return (
    event.type === TICKET_EVENT_TYPE.purchase ||
    event.type === TICKET_EVENT_TYPE.opening
  );
}

/** 一批事件裡最早進到 `orgId` 的時間(D1 取最早);沒有 → null。 */
export function earliestStockedAt(
  events: readonly StockEntryEvent[],
  orgId: string,
): Date | null {
  let earliest: Date | null = null;
  for (const event of events) {
    if (
      isStockEntryInto(event, orgId) &&
      (earliest === null || event.at < earliest)
    ) {
      earliest = event.at;
    }
  }
  return earliest;
}
