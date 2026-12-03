import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type ScheduleAttendanceExportQueryVariables,
  useScheduleAttendanceExportQuery,
} from "@repo/graphql";

import { useSnackbar } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import { downloadWorkbook } from "@/lib/base/reports/excel";
import { attendanceWorkbookOf } from "@/lib/project/schedule-attendance";

import { scheduleErrorKey } from "../schedule-error";
import { useAttendanceText } from "./useAttendanceText";

/** 匯出的結果:存好檔 / 範圍裡沒有班(已提示)/ 失敗(已提示)。 */
export type AttendanceExportResult = "done" | "empty" | "error";

/**
 * 匯出出勤紀錄(工時報表)(`export`;規格 14.7):按下 [匯出] 才向 api 取起迄日期、選的分店的資料,
 * 以輸出報表共用的 Excel 產生器(`buildWorkbook`)存成 `.xlsx`(總表、明細兩張工作表)。
 */
export const useAttendanceExport = (): {
  run: (
    input: ScheduleAttendanceExportQueryVariables["input"],
    period: { fromDate: string; toDate: string },
  ) => Promise<AttendanceExportResult>;
  isPending: boolean;
} => {
  const t = useTranslations("admin.schedule.attendance.export");
  const tErrors = useTranslations("admin.schedule.errors");
  const { session } = useSession();
  const showSnackbar = useSnackbar();
  const text = useAttendanceText();
  const [isPending, setIsPending] = useState(false);

  const run = async (
    input: ScheduleAttendanceExportQueryVariables["input"],
    period: { fromDate: string; toDate: string },
  ): Promise<AttendanceExportResult> => {
    setIsPending(true);
    try {
      const data = await useScheduleAttendanceExportQuery.fetcher(
        session.client,
        { input },
      )();
      const sheets = attendanceWorkbookOf(
        data.scheduleAttendanceExport.orgs,
        {
          sheetNames: {
            summary: t("sheets.summary"),
            detail: t("sheets.detail"),
          },
          headers: {
            date: t("columns.date"),
            person: t("columns.person"),
            org: t("columns.org"),
            entry: t("columns.entry"),
            clockIn: t("columns.clockIn"),
            clockOut: t("columns.clockOut"),
            onDutyHours: t("columns.onDutyHours"),
            breakMinutes: t("columns.breakMinutes"),
            workedHours: t("columns.workedHours"),
            scheduledHours: t("columns.scheduledHours"),
            lateMinutes: t("columns.lateMinutes"),
            earlyLeaveMinutes: t("columns.earlyLeaveMinutes"),
            specialDayCategory: t("columns.specialDayCategory"),
            makeupNote: t("columns.makeupNote"),
          },
          summaryHeaders: {
            person: t("columns.person"),
            total: t("columns.total"),
          },
          supportOrg: (orgName) => t("supportOrg", { name: orgName }),
          temporary: t("temporary"),
          makeup: t("makeup"),
          note: t("note", { from: period.fromDate, to: period.toDate }),
          summaryNote: t("summaryNote"),
        },
        text.timezone,
      );
      if (sheets.length === 0) {
        showSnackbar("info", t("empty"));
        return "empty";
      }
      await downloadWorkbook({
        sheets,
        fileName: t("fileName", { from: period.fromDate, to: period.toDate }),
      });
      return "done";
    } catch (error: unknown) {
      showSnackbar("error", tErrors(scheduleErrorKey(error)));
      return "error";
    } finally {
      setIsPending(false);
    }
  };

  return { run, isPending };
};
