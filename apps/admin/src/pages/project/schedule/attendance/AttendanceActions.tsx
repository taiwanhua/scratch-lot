import { useState } from "react";
import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { Button } from "@repo/ui/button";
import { Stack } from "@repo/ui/stack";

import {
  type AttendanceExportDefaults,
  AttendanceExportDialog,
} from "./AttendanceExportDialog";
import { useMakeupPunchHref } from "./useMakeupPunchHref";

export interface AttendanceActionsProps {
  /** 有 `export`(api 的 abilities) */
  canExport: boolean;
  /** [匯出 Excel] 對話框的預設值(目前分店、看的那個月;依人員(月)多帶那個人) */
  exportDefaults: AttendanceExportDefaults;
}

/** 出勤紀錄工具列右側:[補打卡申請](`create`)、[匯出 Excel](`export`,開匯出對話框)。 */
export const AttendanceActions = ({
  canExport,
  exportDefaults,
}: AttendanceActionsProps) => {
  const t = useTranslations("admin.schedule.attendance");
  const navigate = useNavigate();
  const makeupHref = useMakeupPunchHref();
  const [isExporting, setIsExporting] = useState(false);
  return (
    <Stack
      direction="row"
      spacing={1}
      useFlexGap
      sx={{ flexWrap: "wrap", ml: { sm: "auto" } }}
    >
      {makeupHref !== null && (
        <Button
          variant="outlined"
          onClick={() => {
            void navigate(makeupHref());
          }}
        >
          {t("makeupApply")}
        </Button>
      )}
      {canExport && (
        <Button
          variant="outlined"
          onClick={() => {
            setIsExporting(true);
          }}
        >
          {t("export.button")}
        </Button>
      )}
      {isExporting && (
        <AttendanceExportDialog
          defaults={exportDefaults}
          onClose={() => {
            setIsExporting(false);
          }}
        />
      )}
    </Stack>
  );
};
