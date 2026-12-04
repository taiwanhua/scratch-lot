import { describe, expect, it } from "@jest/globals";

import { buildWorkbook } from "@/lib/base/reports/excel";

import {
  ATTENDANCE_SHEET_COLUMNS,
  type AttendanceSheetRow,
  type AttendanceSheetText,
  attendanceWorkbookOf,
  defaultCheckedPunchIds,
  duplicatePunchIdsOfDay,
  hoursOf,
  monthDaysOf,
  photoPunchOf,
  punchSpanOf,
  unmatchedCountsByDate,
} from "./schedule-attendance";

const TZ = "Asia/Taipei";
const at = (date: string, time: string) =>
  new Date(`${date}T${time}:00+08:00`).toISOString();

const HEADERS = {
  date: "日期",
  person: "人員",
  org: "分店",
  entry: "排班",
  clockIn: "上班",
  clockOut: "下班",
  onDutyHours: "在班時數",
  breakMinutes: "休息",
  workedHours: "實際工時",
  scheduledHours: "排班工時",
  lateMinutes: "遲到",
  earlyLeaveMinutes: "早退",
  specialDayCategory: "特殊日類別",
  makeupNote: "補卡註記",
} as const;

const TEXT: AttendanceSheetText = {
  sheetNames: { summary: "總表", detail: "明細" },
  headers: HEADERS,
  summaryHeaders: { person: "人員", total: "合計" },
  supportOrg: (name) => `${name}(支援)`,
  temporary: "臨",
  makeup: "補卡",
  note: "2026-11-01 – 2026-11-30 出勤紀錄",
  summaryNote: "時數 = 實際工時",
};

const row = (
  overrides: Partial<AttendanceSheetRow> = {},
): AttendanceSheetRow => ({
  userId: "u-wang",
  date: "2026-11-04",
  userName: "王小明",
  orgName: "中山店",
  startAt: at("2026-11-04", "08:30"),
  endAt: at("2026-11-04", "14:30"),
  breakMinutes: 30,
  shortName: "早",
  clockIn: at("2026-11-04", "08:41"),
  clockOut: at("2026-11-04", "14:33"),
  lateMinutes: 11,
  earlyLeaveMinutes: 0,
  workedMinutes: 322,
  scheduledMinutes: 330,
  specialDayCategory: null,
  hasMakeup: false,
  ...overrides,
});

describe("出勤紀錄的匯出 Excel(工時報表;規格 14.7)", () => {
  it("兩張工作表:總表一人一列(各分店時數、支援的分店在後、合計)、明細一班一列(多分店欄)", async () => {
    const sheets = attendanceWorkbookOf(
      [
        {
          orgId: "org-zs",
          orgName: "中山店",
          isSupport: false,
          rows: [
            row(),
            row({
              userId: "u-lin",
              userName: "林美麗",
              startAt: at("2026-11-04", "14:30"),
              endAt: at("2026-11-04", "22:00"),
              workedMinutes: 420,
            }),
            row({
              date: "2026-11-06",
              startAt: at("2026-11-06", "08:30"),
              endAt: at("2026-11-06", "14:30"),
              clockOut: null,
              workedMinutes: null,
            }),
          ],
        },
        {
          orgId: "org-hc",
          orgName: "新竹店",
          isSupport: true,
          rows: [
            row({
              orgName: "新竹店",
              date: "2026-11-05",
              startAt: at("2026-11-05", "08:30"),
              endAt: at("2026-11-05", "14:30"),
              shortName: null,
              workedMinutes: 300,
              lateMinutes: 0,
              specialDayCategory: "店慶",
              hasMakeup: true,
            }),
          ],
        },
      ],
      TEXT,
      TZ,
    );
    const workbook = await buildWorkbook({ sheets });
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "總表",
      "明細",
    ]);

    const summary = workbook.getWorksheet("總表");
    // 第 1、2 列是說明、第 3 列是表頭
    expect(summary?.getRow(1).getCell(1).value).toBe(
      "2026-11-01 – 2026-11-30 出勤紀錄",
    );
    const valuesOf = (index: number) =>
      [1, 2, 3, 4].map((cell) => summary?.getRow(index).getCell(cell).value);
    expect(valuesOf(3)).toEqual(["人員", "中山店", "新竹店(支援)", "合計"]);
    // 依姓名(zh-Hant):王 < 林;王 中山 322 分(缺卡那班不算)、新竹 300 分、合計 622 分
    expect(valuesOf(4)).toEqual(["王小明", 5.4, 5, 10.4]);
    expect(valuesOf(5)).toEqual(["林美麗", 7, null, 7]);

    const detail = workbook.getWorksheet("明細");
    expect(
      ATTENDANCE_SHEET_COLUMNS.map(
        (_, index) => detail?.getRow(2).getCell(index + 1).value,
      ),
    ).toEqual([
      "日期",
      "人員",
      "分店",
      "排班",
      "上班",
      "下班",
      "在班時數",
      "休息",
      "實際工時",
      "排班工時",
      "遲到",
      "早退",
      "特殊日類別",
      "補卡註記",
    ]);
    // 全部分店合在一張、依上班時點
    expect(
      [3, 4, 5, 6].map((index) => [
        detail?.getRow(index).getCell(2).value,
        detail?.getRow(index).getCell(3).value,
      ]),
    ).toEqual([
      ["王小明", "中山店"],
      ["林美麗", "中山店"],
      ["王小明", "新竹店"],
      ["王小明", "中山店"],
    ]);
    expect(
      ATTENDANCE_SHEET_COLUMNS.map(
        (_, index) => detail?.getRow(3).getCell(index + 1).value,
      ),
    ).toEqual([
      "2026-11-04",
      "王小明",
      "中山店",
      "早 08:30–14:30",
      "08:41",
      "14:33",
      5.9,
      30,
      5.4,
      5.5,
      11,
      null,
      null,
      null,
    ]);
    expect(
      ATTENDANCE_SHEET_COLUMNS.map(
        (_, index) => detail?.getRow(5).getCell(index + 1).value,
      ),
    ).toEqual([
      "2026-11-05",
      "王小明",
      "新竹店",
      "臨 08:30–14:30",
      "08:41",
      "14:33",
      5.9,
      30,
      5,
      5.5,
      null,
      null,
      "店慶",
      "補卡",
    ]);
  });

  it("沒有任何班 → 不產生工作表", () => {
    expect(
      attendanceWorkbookOf(
        [{ orgId: "org-zs", orgName: "中山店", isSupport: false, rows: [] }],
        TEXT,
        TZ,
      ),
    ).toEqual([]);
    expect(attendanceWorkbookOf([], TEXT, TZ)).toEqual([]);
  });

  it("對話框預設起迄日期 = 那個月的第一天與最後一天", () => {
    expect(monthDaysOf("2026-11")).toEqual({
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
    });
    expect(monthDaysOf("2028-02")).toEqual({
      fromDate: "2028-02-01",
      toDate: "2028-02-29",
    });
    expect(monthDaysOf("2026-13")).toBeNull();
  });

  it("小時一位小數", () => {
    expect(hoursOf(322)).toBe("5.4");
    expect(hoursOf(330)).toBe("5.5");
    expect(hoursOf(null)).toBeNull();
  });
});

describe("排班對話框的未對應排班的打卡(規格 14.5)", () => {
  const punches = [
    { id: "p1", type: "in", at: at("2026-11-05", "08:27") },
    { id: "p2", type: "in", at: at("2026-11-05", "08:31") },
    { id: "p3", type: "out", at: at("2026-11-05", "14:36") },
    { id: "p4", type: "out", at: at("2026-11-05", "20:00") },
  ];

  it("重複打卡:上班取最早、下班取最晚,其餘重複", () => {
    expect(
      [...duplicatePunchIdsOfDay(punches)].toSorted((a, b) =>
        a.localeCompare(b, "zh-Hant"),
      ),
    ).toEqual(["p2", "p3"]);
  });

  it("預設勾選:排班前後容許時間內、重複打卡不勾;還沒有時間 = 不勾", () => {
    const span = {
      startAt: at("2026-11-05", "08:30"),
      endAt: at("2026-11-05", "14:30"),
    };
    // p3 是重複(p4 較晚),p4 在容許 60 分鐘外
    expect([...defaultCheckedPunchIds(punches, span, 60)]).toEqual(["p1"]);
    expect(
      [...defaultCheckedPunchIds(punches, span, 400)].toSorted((a, b) =>
        a.localeCompare(b, "zh-Hant"),
      ),
    ).toEqual(["p1", "p4"]);
    expect(defaultCheckedPunchIds(punches, null, 60).size).toBe(0);
  });

  it("上下班時間改用打卡時間:勾選的上班卡最早、下班卡最晚;沒有那一種 = null", () => {
    expect(punchSpanOf(punches, new Set(["p1", "p2", "p3"]))).toEqual({
      startAt: at("2026-11-05", "08:27"),
      endAt: at("2026-11-05", "14:36"),
    });
    expect(punchSpanOf(punches, new Set(["p2"]))).toEqual({
      startAt: at("2026-11-05", "08:31"),
      endAt: null,
    });
  });

  it("月檢視每天的張數", () => {
    expect(
      unmatchedCountsByDate([
        { date: "2026-11-01" },
        { date: "2026-11-01" },
        { date: "2026-11-04" },
      ]),
    ).toEqual(
      new Map([
        ["2026-11-01", 2],
        ["2026-11-04", 1],
      ]),
    );
  });
});

/** 出勤列的一張打卡(只放找照片要的欄位)。 */
const photoPunch = (
  id: string,
  type: string,
  at: string,
  hasPhoto: boolean,
  duplicate = false,
) => ({ id, type, at, hasPhoto, duplicate });

describe("photoPunchOf(出勤列的上 / 下班時間是哪張卡、有沒有照片)", () => {
  const punches = [
    photoPunch("a", "in", "2026-11-04T06:22:00.000Z", true),
    photoPunch("b", "in", "2026-11-04T06:22:00Z", false, true),
    photoPunch("c", "out", "2026-11-04T14:01:00.000Z", false),
  ];

  it("同類型、時間相同(寫法不同也算)、沒標重複、有照片的那一張", () => {
    expect(photoPunchOf(punches, "in", "2026-11-04T06:22:00Z")?.id).toBe("a");
  });

  it("那張卡沒照片、沒有時間 → null", () => {
    expect(photoPunchOf(punches, "out", "2026-11-04T14:01:00.000Z")).toBeNull();
    expect(photoPunchOf(punches, "in", null)).toBeNull();
  });
});
