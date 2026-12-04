import { describe, expect, it } from "@jest/globals";

import {
  EXPIRY_STATE_TONES,
  daysUntilExpiry,
  discontinuedFilterOf,
  discontinuedStateOf,
  expiryBoundsOf,
  expiryStateOf,
  isExpiryFilterState,
} from "./expiry";

const TZ = "Asia/Taipei";
const today = { year: 2026, month: 10, day: 16 };
/** 台北某天 00:00 的時點(UTC 前一天 16:00)。 */
const taipeiDay = (month: number, day: number) =>
  new Date(Date.UTC(2026, month - 1, day) - 8 * 3_600_000);

describe("到期狀態(證照、停售日共用)", () => {
  it("今天起 30 天內(含今天、含第 30 天)= 即將到期;早於今天 = 已過;其他 = 正常", () => {
    expect(expiryStateOf(taipeiDay(10, 16), today, TZ)).toBe("expiring");
    expect(expiryStateOf(taipeiDay(11, 15), today, TZ)).toBe("expiring");
    expect(expiryStateOf(taipeiDay(11, 16), today, TZ)).toBe("ok");
    expect(expiryStateOf(taipeiDay(10, 15), today, TZ)).toBe("expired");
  });

  it("剩幾天以租戶時區的日曆天算(台北 23:30 仍是同一天)", () => {
    const lateNight = new Date(taipeiDay(11, 1).getTime() + 23.5 * 3_600_000);
    expect(daysUntilExpiry(lateNight, today, TZ)).toBe(16);
  });

  it("篩選門檻:今天 00:00 與今天 + 31 天 00:00(租戶時區)", () => {
    const bounds = expiryBoundsOf(today, TZ);
    expect(bounds.todayStart).toEqual(taipeiDay(10, 16));
    expect(bounds.warningEnd).toEqual(taipeiDay(11, 16));
  });

  it("色調:正常一般色、即將到期警告色、已過錯誤色;篩選只收兩種", () => {
    expect(EXPIRY_STATE_TONES).toEqual({
      ok: "grey",
      expiring: "warning",
      expired: "error",
    });
    expect(isExpiryFilterState("expiring")).toBe(true);
    expect(isExpiryFilterState("ok")).toBe(false);
  });
});

describe("遊戲停售日的標示與篩選", () => {
  it("只在販售中標示;停售的遊戲不標,但照樣給剩幾天", () => {
    expect(
      discontinuedStateOf(
        { onSale: true, discontinuedAt: taipeiDay(11, 1) },
        today,
        TZ,
      ),
    ).toEqual({ state: "expiring", days: 16 });
    expect(
      discontinuedStateOf(
        { onSale: false, discontinuedAt: taipeiDay(9, 1) },
        today,
        TZ,
      ),
    ).toEqual({ state: "ok", days: -45 });
    expect(
      discontinuedStateOf({ onSale: true, discontinuedAt: null }, today, TZ),
    ).toEqual({ state: "ok", days: null });
  });

  it("篩選條件限販售中,已過 = 早於今天,30 天內 = 今天到今天 + 30", () => {
    expect(discontinuedFilterOf("expired", today, TZ, "on_sale")).toEqual({
      status: "on_sale",
      discontinuedAt: { $lt: taipeiDay(10, 16) },
    });
    expect(discontinuedFilterOf("expiring", today, TZ, "on_sale")).toEqual({
      status: "on_sale",
      discontinuedAt: { $gte: taipeiDay(10, 16), $lt: taipeiDay(11, 16) },
    });
  });
});
