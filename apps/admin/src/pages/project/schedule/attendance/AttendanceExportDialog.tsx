import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  ATTENDANCE_EXPORT_MAX_MONTHS,
  ATTENDANCE_EXPORT_MAX_ORGS,
  isAttendanceExportRangeAllowed,
} from "@repo/domain/project/schedule-settings";
import { Button } from "@repo/ui/button";
import { Checkbox } from "@repo/ui/checkbox";
import { DatePicker } from "@repo/ui/date-picker";
import { Dialog } from "@repo/ui/dialog";
import { FormControlLabel } from "@repo/ui/form-control-label";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { OrgTreeSelect } from "@/components/base/OrgTreeSelect/OrgTreeSelect";
import {
  type FieldErrorTexts,
  withoutFieldError,
} from "@/lib/base/field-errors";
import { dayRangeOf } from "@/lib/project/schedule-roster";

import { useAttendanceExport } from "./useAttendanceExport";
import { useAttendanceText } from "./useAttendanceText";

/** 對話框打開時的預設值(目前分店、看的那個月;依人員(月)多帶那個人)。 */
export interface AttendanceExportDefaults {
  orgId: string;
  /** 起日 / 迄日 `YYYY-MM-DD`(預設看的那個月的第一天與最後一天) */
  fromDate: string;
  toDate: string;
  /** 依人員(月):只匯出這個人 */
  userId?: string;
  userName?: string;
}

export interface AttendanceExportDialogProps {
  defaults: AttendanceExportDefaults;
  onClose: () => void;
}

type Field = "orgIds" | "fromDate" | "toDate";

/**
 * 匯出出勤紀錄(工時報表)(SC-67;規格 14.7):分店可多選(最多 20 家,預設目前分店)、起迄日期
 * (預設看的那個月,最長 3 個月)、勾「含支援其他分店的時數」(預設不勾)→ Excel 兩張工作表
 * (總表、明細)。沒有 `view-all` 只匯出自己的(api 擋)。手機全螢幕。
 */
export const AttendanceExportDialog = ({
  defaults,
  onClose,
}: AttendanceExportDialogProps) => {
  const t = useTranslations("admin.schedule.attendance.export");
  const tCommon = useTranslations("admin.schedule.common");
  const text = useAttendanceText();
  const isMobile = useBreakpointDown("sm");
  const exporter = useAttendanceExport();
  const [orgIds, setOrgIds] = useState<string[]>([defaults.orgId]);
  const [fromDate, setFromDate] = useState<string | null>(defaults.fromDate);
  const [toDate, setToDate] = useState<string | null>(defaults.toDate);
  const [includeSupport, setIncludeSupport] = useState(false);
  const [errors, setErrors] = useState<FieldErrorTexts<Field>>({});

  const submit = () => {
    const next: FieldErrorTexts<Field> = {};
    if (orgIds.length === 0) {
      next.orgIds = t("errors.orgsRequired");
    }
    if (fromDate === null) {
      next.fromDate = t("errors.required");
    }
    if (toDate === null) {
      next.toDate = t("errors.required");
    }
    const range =
      fromDate === null || toDate === null
        ? null
        : dayRangeOf(fromDate, toDate, text.timezone);
    if (fromDate !== null && toDate !== null && toDate < fromDate) {
      next.toDate = t("errors.toBeforeFrom");
    } else if (
      range !== null &&
      !isAttendanceExportRangeAllowed(
        Date.parse(range.from),
        Date.parse(range.to),
        text.timezone,
      )
    ) {
      next.toDate = t("errors.tooLong", {
        months: ATTENDANCE_EXPORT_MAX_MONTHS,
      });
    }
    setErrors(next);
    if (
      Object.keys(next).length > 0 ||
      range === null ||
      fromDate === null ||
      toDate === null
    ) {
      return;
    }
    void exporter
      .run(
        {
          ...range,
          orgIds,
          includeSupport,
          ...(defaults.userId === undefined ? {} : { userId: defaults.userId }),
        },
        { fromDate, toDate },
      )
      .then((result) => {
        if (result === "done") {
          onClose();
        }
      });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      fullWidth
      fullScreen={isMobile}
      maxWidth="xs"
      title={t("title")}
      actions={
        <>
          <Button variant="text" onClick={onClose}>
            {tCommon("cancel")}
          </Button>
          <Button disabled={exporter.isPending} onClick={submit}>
            {exporter.isPending ? t("exporting") : t("submit")}
          </Button>
        </>
      }
    >
      <Stack spacing={2} sx={{ pt: 1 }}>
        {(defaults.userName ?? "") !== "" && (
          <Typography variant="body2" color="textSecondary">
            {t("onlyPerson", { name: defaults.userName ?? "" })}
          </Typography>
        )}
        <OrgTreeSelect
          // 業務頁篩選(用法表 ⑤):可見範圍內的才能選,多選加上限
          scope="visible"
          label={t("orgs")}
          isMultiSelect
          maxCount={ATTENDANCE_EXPORT_MAX_ORGS}
          value={orgIds}
          onChange={(ids) => {
            setOrgIds(ids);
            setErrors((current) => withoutFieldError(current, "orgIds"));
          }}
          error={errors.orgIds !== undefined}
          helperText={errors.orgIds}
          fullWidth
        />
        <Stack direction="row" spacing={1.5}>
          <DatePicker
            label={t("fromDate")}
            value={fromDate}
            required
            fullWidth
            error={errors.fromDate !== undefined}
            helperText={errors.fromDate}
            onChange={(next) => {
              setFromDate(next);
              setErrors((current) =>
                withoutFieldError<Field>(
                  withoutFieldError<Field>(current, "fromDate"),
                  "toDate",
                ),
              );
            }}
          />
          <DatePicker
            label={t("toDate")}
            value={toDate}
            required
            fullWidth
            error={errors.toDate !== undefined}
            helperText={errors.toDate}
            onChange={(next) => {
              setToDate(next);
              setErrors((current) => withoutFieldError(current, "toDate"));
            }}
          />
        </Stack>
        <FormControlLabel
          label={t("includeSupport")}
          control={
            <Checkbox
              checked={includeSupport}
              onChange={(event) => {
                setIncludeSupport(event.target.checked);
              }}
            />
          }
        />
        <Typography variant="body2" color="textSecondary">
          {t("hint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
