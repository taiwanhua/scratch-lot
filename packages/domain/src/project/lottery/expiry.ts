import {
  type LocalDate,
  addLocalDays,
  localDateDiff,
  localDateOf,
  startOfLocalDay,
} from "../../form/temporal";

/**
 * 到期狀態(經銷商證照到期、遊戲停售日共用;詞彙表「即將停售 / 已過停售日」,專案規格 5.1、5.2):
 * 以租戶時區的日曆天算,到期日在今天起 `EXPIRY_WARNING_DAYS` 天內(含今天)= 即將到期,早於今天 = 已過。
 * api 算狀態與列表篩選的時點門檻,admin 用 `EXPIRY_STATE_TONES` 上色(標籤色名同 `@repo/ui/tag` 的 `TagTone`)。
 */
export const EXPIRY_WARNING_DAYS = 30;

export const EXPIRY_STATES = ["ok", "expiring", "expired"] as const;
export type ExpiryState = (typeof EXPIRY_STATES)[number];

/** 列表可以篩的兩種(證照的 `ok` 另由經銷商列表處理)。 */
export const EXPIRY_FILTER_STATES = ["expiring", "expired"] as const;
export type ExpiryFilterState = (typeof EXPIRY_FILTER_STATES)[number];

export const isExpiryFilterState = (
  value: unknown,
): value is ExpiryFilterState =>
  typeof value === "string" &&
  (EXPIRY_FILTER_STATES as readonly string[]).includes(value);

/** 狀態的標籤色:正常一般色、即將到期警告色、已過錯誤色。 */
export const EXPIRY_STATE_TONES = {
  ok: "grey",
  expiring: "warning",
  expired: "error",
} as const satisfies Record<ExpiryState, "grey" | "warning" | "error">;

/** 從今天到到期日還有幾天(租戶時區的日曆天;今天到期 = 0,已過 = 負數)。 */
export function daysUntilExpiry(
  expiresAt: Date,
  today: LocalDate,
  timezone: string,
): number {
  return localDateDiff(today, localDateOf(expiresAt.getTime(), timezone));
}

export function expiryStateOf(
  expiresAt: Date,
  today: LocalDate,
  timezone: string,
): ExpiryState {
  const days = daysUntilExpiry(expiresAt, today, timezone);
  if (days < 0) {
    return "expired";
  }
  return days <= EXPIRY_WARNING_DAYS ? "expiring" : "ok";
}

/**
 * 資料庫篩選用的時點門檻(以「今天」算):到期日 < `todayStart` = 已過;
 * `todayStart` ≤ 到期日 < `warningEnd` = 即將到期(到期日 ≤ 今天 + 30)。
 */
export function expiryBoundsOf(
  today: LocalDate,
  timezone: string,
): { todayStart: Date; warningEnd: Date } {
  return {
    todayStart: new Date(startOfLocalDay(today, timezone)),
    warningEnd: new Date(
      startOfLocalDay(addLocalDays(today, EXPIRY_WARNING_DAYS + 1), timezone),
    ),
  };
}

/**
 * 遊戲停售日的標示(L1):只在狀態仍是販售中時標即將停售 / 已過停售日;停售的遊戲、沒有停售日 = 正常。
 * `days` = 距停售日幾天(有停售日就給,不論狀態)。
 */
export function discontinuedStateOf(
  game: { onSale: boolean; discontinuedAt: Date | null | undefined },
  today: LocalDate,
  timezone: string,
): { state: ExpiryState; days: number | null } {
  if (!(game.discontinuedAt instanceof Date)) {
    return { state: "ok", days: null };
  }
  return {
    state: game.onSale
      ? expiryStateOf(game.discontinuedAt, today, timezone)
      : "ok",
    days: daysUntilExpiry(game.discontinuedAt, today, timezone),
  };
}

/** 停售日篩選(L4)→ 遊戲的資料庫條件(只列販售中;租戶時區的日曆天)。 */
export function discontinuedFilterOf(
  state: ExpiryFilterState,
  today: LocalDate,
  timezone: string,
  onSaleStatus: string,
): Record<string, unknown> {
  const { todayStart, warningEnd } = expiryBoundsOf(today, timezone);
  return {
    status: onSaleStatus,
    discontinuedAt:
      state === "expired"
        ? { $lt: todayStart }
        : { $gte: todayStart, $lt: warningEnd },
  };
}
