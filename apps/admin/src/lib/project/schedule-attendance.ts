import { compareDisplayName } from "@repo/domain/collation";
import {
  addLocalDays,
  addLocalMonths,
  formatTemporal,
  localDateText,
  parseLocalMonth,
} from "@repo/domain/form";

import type { SheetColumn, SheetData } from "@/lib/base/reports/excel";

import { localPartsOf } from "./schedule-roster";

/**
 * 出勤紀錄(規格 14.7)與排班對話框的未對應打卡區塊(規格 14.5)的純函式。
 * 遲到 / 早退、工時、缺卡由 api 算好;這裡只組畫面與 Excel 要的值。
 */

const MS_PER_MINUTE = 60_000;

/** 分鐘 → 小時(一位小數,例 322 → "5.4");null → null。 */
export const hoursOf = (minutes: number | null | undefined): string | null =>
  minutes === null || minutes === undefined
    ? null
    : (Math.round((minutes / 60) * 10) / 10).toFixed(1);

/** 月份鍵 `YYYY-MM` → 那個月的第一天與最後一天 `YYYY-MM-DD`(匯出對話框的預設起迄日期);不合法 → null。 */
export const monthDaysOf = (
  month: string,
): { fromDate: string; toDate: string } | null => {
  const parsed = parseLocalMonth(month);
  if (parsed === null) {
    return null;
  }
  const next = addLocalMonths(parsed, 1);
  return {
    fromDate: localDateText({ ...parsed, day: 1 }),
    toDate: localDateText(addLocalDays({ ...next, day: 1 }, -1)),
  };
};

/** 一筆出勤列(Excel 用到的欄位;api 的 `ScheduleAttendanceRow`)。 */
export interface AttendanceSheetRow {
  userId: string;
  /** 那天(租戶時區 00:00 的時點) */
  date: string;
  userName: string;
  orgName: string;
  startAt: string;
  endAt: string;
  breakMinutes: number;
  shortName?: string | null;
  clockIn?: string | null;
  clockOut?: string | null;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  workedMinutes?: number | null;
  scheduledMinutes: number;
  specialDayCategory?: string | null;
  specialDayName?: string | null;
  hasMakeup: boolean;
}

/** 匯出的一家分店(api 的 `ScheduleAttendanceExportOrg`):選的範圍在前、支援的在後。 */
export interface AttendanceExportOrg {
  orgId: string;
  orgName: string;
  /** 不在選的範圍,勾了「含員工支援其他分店的時數」才列 */
  isSupport: boolean;
  rows: readonly AttendanceSheetRow[];
}

/** 明細的欄位(規格 14.7 的順序,前面多日期、人員與分店);表頭文字由呼叫端翻譯好。 */
export const ATTENDANCE_SHEET_COLUMNS = [
  "date",
  "person",
  "org",
  "entry",
  "clockIn",
  "clockOut",
  "onDutyHours",
  "breakMinutes",
  "workedHours",
  "scheduledHours",
  "lateMinutes",
  "earlyLeaveMinutes",
  "specialDayCategory",
  "makeupNote",
] as const;

export type AttendanceSheetColumn = (typeof ATTENDANCE_SHEET_COLUMNS)[number];

export interface AttendanceSheetText {
  /** 工作表名稱:總表、明細 */
  sheetNames: { summary: string; detail: string };
  /** 明細的表頭(依 `ATTENDANCE_SHEET_COLUMNS`) */
  headers: Readonly<Record<AttendanceSheetColumn, string>>;
  /** 總表的表頭:人員、合計 */
  summaryHeaders: { person: string; total: string };
  /** 總表裡支援的分店欄名(例「新竹店(支援)」) */
  supportOrg: (orgName: string) => string;
  /** 排班欄:「早 08:30–14:30」;沒有範本簡稱用「臨」 */
  temporary: string;
  /** 補卡註記欄的文字(有補打卡寫入的卡) */
  makeup: string;
  /** 兩張工作表上方的說明列(例「2026-11-01 – 2026-11-30 出勤紀錄」) */
  note: string;
  /** 總表多一列:時數怎麼算 */
  summaryNote: string;
}

const WIDTHS: Partial<Record<AttendanceSheetColumn, number>> = {
  date: 12,
  person: 12,
  org: 14,
  entry: 20,
  specialDayCategory: 14,
};

const NUMERIC: ReadonlySet<AttendanceSheetColumn> = new Set([
  "onDutyHours",
  "breakMinutes",
  "workedHours",
  "scheduledHours",
  "lateMinutes",
  "earlyLeaveMinutes",
]);

const timeOf = (value: string | null | undefined, timezone: string) =>
  value === null || value === undefined
    ? null
    : localPartsOf(value, timezone).time;

const numberOrNull = (value: string | null): number | null =>
  value === null ? null : Number(value);

const orgColumnKey = (orgId: string) => `org:${orgId}`;
const TOTAL_KEY = "total";

/**
 * 總表:一人一列(依姓名),每家分店一欄(選的在前、支援的在後)+ 合計。
 * 時數 = 那個人在那家店的實際工時加總(下班 − 上班 − 休息;缺卡的班不算),一位小數;沒有班的格子空白。
 */
const summarySheetOf = (
  orgs: readonly AttendanceExportOrg[],
  text: AttendanceSheetText,
): SheetData => {
  const people = new Map<
    string,
    { name: string; byOrg: Map<string, number>; total: number }
  >();
  for (const org of orgs) {
    for (const row of org.rows) {
      const person = people.get(row.userId) ?? {
        name: row.userName,
        byOrg: new Map<string, number>(),
        total: 0,
      };
      const minutes = row.workedMinutes ?? 0;
      person.byOrg.set(org.orgId, (person.byOrg.get(org.orgId) ?? 0) + minutes);
      person.total += minutes;
      people.set(row.userId, person);
    }
  }
  const columns: SheetColumn[] = [
    { key: "person", header: text.summaryHeaders.person, width: 12 },
    ...orgs.map((org) => ({
      key: orgColumnKey(org.orgId),
      header: org.isSupport ? text.supportOrg(org.orgName) : org.orgName,
      width: 14,
      align: "right" as const,
    })),
    {
      key: TOTAL_KEY,
      header: text.summaryHeaders.total,
      width: 10,
      align: "right" as const,
    },
  ];
  return {
    name: text.sheetNames.summary,
    notes: [text.note, text.summaryNote],
    columns,
    rows: [...people.values()]
      .toSorted((left, right) => compareDisplayName(left.name, right.name))
      .map((person) => ({
        person: person.name,
        ...Object.fromEntries(
          orgs.map((org) => {
            const minutes = person.byOrg.get(org.orgId);
            return [
              orgColumnKey(org.orgId),
              minutes === undefined ? null : numberOrNull(hoursOf(minutes)),
            ];
          }),
        ),
        [TOTAL_KEY]: numberOrNull(hoursOf(person.total)),
      })),
  };
};

/** 明細:一班一列(全部分店合在一張,依上班時點);欄位同規格 14.7,多分店欄。 */
const detailSheetOf = (
  orgs: readonly AttendanceExportOrg[],
  text: AttendanceSheetText,
  timezone: string,
): SheetData => {
  const columns: SheetColumn[] = ATTENDANCE_SHEET_COLUMNS.map((key) => ({
    key,
    header: text.headers[key],
    ...(WIDTHS[key] === undefined ? {} : { width: WIDTHS[key] }),
    ...(NUMERIC.has(key) ? { align: "right" as const } : {}),
  }));
  const rows = orgs
    .flatMap((org) => org.rows)
    .toSorted(
      (left, right) =>
        Date.parse(left.startAt) - Date.parse(right.startAt) ||
        compareDisplayName(left.orgName, right.orgName) ||
        compareDisplayName(left.userName, right.userName),
    );
  return {
    name: text.sheetNames.detail,
    notes: [text.note],
    columns,
    rows: rows.map((row) => {
      const clockIn = row.clockIn ?? null;
      const clockOut = row.clockOut ?? null;
      const onDuty =
        clockIn === null || clockOut === null
          ? null
          : Math.round(
              (new Date(clockOut).getTime() - new Date(clockIn).getTime()) /
                MS_PER_MINUTE,
            );
      return {
        date: formatTemporal(row.date, { type: "date", timezone }),
        person: row.userName,
        org: row.orgName,
        entry: `${row.shortName ?? text.temporary} ${timeOf(row.startAt, timezone) ?? ""}–${timeOf(row.endAt, timezone) ?? ""}`,
        clockIn: timeOf(clockIn, timezone),
        clockOut: timeOf(clockOut, timezone),
        onDutyHours: numberOrNull(hoursOf(onDuty)),
        breakMinutes: row.breakMinutes,
        workedHours: numberOrNull(hoursOf(row.workedMinutes)),
        scheduledHours: numberOrNull(hoursOf(row.scheduledMinutes)),
        lateMinutes: row.lateMinutes > 0 ? row.lateMinutes : null,
        earlyLeaveMinutes:
          row.earlyLeaveMinutes > 0 ? row.earlyLeaveMinutes : null,
        specialDayCategory:
          row.specialDayCategory ?? row.specialDayName ?? null,
        makeupNote: row.hasMakeup ? text.makeup : null,
      };
    }),
  };
};

/**
 * 出勤紀錄的 [匯出 Excel](工時報表;規格 14.7):兩張工作表 ——「總表」一人一列(各分店時數與合計)、
 * 「明細」一班一列(在班時數 = 下班 − 上班;實際工時 = 下班 − 上班 − 休息;遲到 / 早退沒有就空白)。
 * 沒有任何班 → 空陣列(呼叫端提示沒有資料)。不做薪資計算。
 */
export const attendanceWorkbookOf = (
  orgs: readonly AttendanceExportOrg[],
  text: AttendanceSheetText,
  timezone: string,
): SheetData[] =>
  orgs.every((org) => org.rows.length === 0)
    ? []
    : [summarySheetOf(orgs, text), detailSheetOf(orgs, text, timezone)];

// ---- 排班對話框:未對應排班的打卡區塊(規格 14.5) ----

export interface DayPunch {
  id: string;
  type: string;
  at: string;
}

/**
 * 同一天未對應排班的卡裡的「重複打卡」:上班取最早、下班取最晚,其餘標重複(同 api 的打卡規則)。
 */
export const duplicatePunchIdsOfDay = (
  punches: readonly DayPunch[],
): Set<string> => {
  const duplicates = new Set<string>();
  for (const type of ["in", "out"] as const) {
    const same = punches.filter((punch) => punch.type === type);
    const kept = same.reduce<DayPunch | null>((best, punch) => {
      if (best === null) {
        return punch;
      }
      const time = new Date(punch.at).getTime();
      const bestTime = new Date(best.at).getTime();
      const isBetter = type === "in" ? time < bestTime : time > bestTime;
      return isBetter ? punch : best;
    }, null);
    for (const punch of same) {
      if (punch !== kept) {
        duplicates.add(punch.id);
      }
    }
  }
  return duplicates;
};

/**
 * 預設勾選:排班時間前後 `toleranceMinutes` 內的卡,重複打卡不勾。
 * 排班時間還沒填好(新增時)= 不預設勾。
 */
export const defaultCheckedPunchIds = (
  punches: readonly DayPunch[],
  span: { startAt: string; endAt: string } | null,
  toleranceMinutes: number,
): Set<string> => {
  if (span === null) {
    return new Set();
  }
  const margin = toleranceMinutes * MS_PER_MINUTE;
  const from = new Date(span.startAt).getTime() - margin;
  const to = new Date(span.endAt).getTime() + margin;
  const duplicates = duplicatePunchIdsOfDay(punches);
  return new Set(
    punches
      .filter((punch) => {
        const time = new Date(punch.at).getTime();
        return !duplicates.has(punch.id) && time >= from && time <= to;
      })
      .map((punch) => punch.id),
  );
};

/** 勾了「上下班時間改用打卡時間」:勾選的上班卡中最早的、下班卡中最晚的(沒有那一種 = null)。 */
export const punchSpanOf = (
  punches: readonly DayPunch[],
  checked: ReadonlySet<string>,
): { startAt: string | null; endAt: string | null } => {
  const chosen = punches.filter((punch) => checked.has(punch.id));
  const pick = (type: string, earliest: boolean): string | null => {
    const times = chosen
      .filter((punch) => punch.type === type)
      .map((punch) => new Date(punch.at).getTime());
    if (times.length === 0) {
      return null;
    }
    return new Date(
      earliest ? Math.min(...times) : Math.max(...times),
    ).toISOString();
  };
  return { startAt: pick("in", true), endAt: pick("out", false) };
};

/** 某家店每一天未對應排班的卡張數(月檢視的 ⏲)。 */
export const unmatchedCountsByDate = (
  punches: readonly { date: string }[],
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const punch of punches) {
    counts.set(punch.date, (counts.get(punch.date) ?? 0) + 1);
  }
  return counts;
};

/** 某人某天未對應排班的卡(依時間)。 */
export const unmatchedOfPersonDay = <
  Punch extends DayPunch & { userId: string; date: string },
>(
  punches: readonly Punch[],
  userId: string,
  date: string,
): Punch[] =>
  punches
    .filter((punch) => punch.userId === userId && punch.date === date)
    .toSorted(
      (left, right) =>
        new Date(left.at).getTime() - new Date(right.at).getTime(),
    );

/** 出勤列的一張打卡(找照片用的欄位)。 */
export interface PhotoPunchLike {
  type: string;
  at: string;
  duplicate: boolean;
  hasPhoto: boolean;
}

/**
 * 出勤列的上班 / 下班時間是哪一張卡:同類型、時間等於那個時間、沒標重複的那一張(上班取最早、下班取最晚,
 * api 算好的 `clockIn` / `clockOut` 就是它的時間);那張卡有照片才回,沒有 → null(客戶回饋 2026-12 第 7 節)。
 */
export const photoPunchOf = <T extends PhotoPunchLike>(
  punches: readonly T[],
  type: "in" | "out",
  at: string | null | undefined,
): T | null => {
  if (at === null || at === undefined) {
    return null;
  }
  const time = Date.parse(at);
  return (
    punches.find(
      (punch) =>
        punch.type === type &&
        !punch.duplicate &&
        punch.hasPhoto &&
        Date.parse(punch.at) === time,
    ) ?? null
  );
};
