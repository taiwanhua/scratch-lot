import { type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";

import {
  type ScheduleAttendancePunchFieldsFragment,
  useScheduleAttendancePunchPhotoUrlQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { IconButton } from "@repo/ui/icon-button";
import { ViewIcon } from "@repo/ui/icons";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";
import { photoPunchOf } from "@/lib/project/schedule-attendance";

import { useAttendanceText } from "./useAttendanceText";

type Punch = ScheduleAttendancePunchFieldsFragment;

/**
 * 打卡照片的圖示(出勤紀錄上、下班時間旁;客戶回饋 2026-12 第 7 節):點開對話框才向 api 要短效讀取網址
 * (`scheduleAttendancePunchPhotoUrl`,範圍同出勤紀錄,補打卡的照片另要讀得到申請)。
 */
export const PunchPhotoButton = ({
  punch,
  label,
}: {
  punch: Punch;
  /** 對話框標題與圖示的說明(「上班 08:24 的打卡照片」) */
  label: string;
}) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const query = useScheduleAttendancePunchPhotoUrlQuery(
    session.client,
    { punchId: punch.id },
    { enabled: open, staleTime: 0, gcTime: 0 },
  );
  const url = query.data?.scheduleAttendancePunchPhotoUrl ?? null;

  let body = (
    <Typography variant="body2" color="textSecondary">
      {t("loading")}
    </Typography>
  );
  if (query.isError) {
    body = <Alert severity="error">{t("loadFailed")}</Alert>;
  } else if (query.isSuccess && url === null) {
    body = <Alert severity="info">{t("none")}</Alert>;
  } else if (url !== null) {
    body = (
      <Box
        sx={{
          "& img": {
            display: "block",
            maxWidth: "100%",
            maxHeight: "70vh",
            mx: "auto",
          },
        }}
      >
        <img src={url} alt={label} />
      </Box>
    );
  }

  return (
    <>
      <IconButton
        size="small"
        aria-label={label}
        data-punch-photo={punch.id}
        onClick={() => {
          setOpen(true);
        }}
      >
        <ViewIcon fontSize="small" />
      </IconButton>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
        }}
        title={label}
        fullWidth
        maxWidth="sm"
        actions={
          <Button
            onClick={() => {
              setOpen(false);
            }}
          >
            {t("close")}
          </Button>
        }
      >
        {body}
      </Dialog>
    </>
  );
};

/**
 * 出勤列的上班 / 下班時間 + (那張卡有照片時)照片圖示。`children` = 時間文字(或「缺卡」「—」)。
 */
export const ClockWithPhoto = ({
  punches,
  type,
  at,
  timeText,
  children,
}: {
  punches: readonly Punch[];
  type: "in" | "out";
  at: string | null | undefined;
  /** 時間的文字(標題用;沒有時間就不會有照片) */
  timeText: string | null;
  children: ReactNode;
}) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const punch = photoPunchOf(punches, type, at);
  if (punch === null) {
    return <>{children}</>;
  }
  return (
    <Stack
      direction="row"
      spacing={0.25}
      component="span"
      sx={{ alignItems: "center", display: "inline-flex" }}
    >
      <span>{children}</span>
      <PunchPhotoButton
        punch={punch}
        label={t(type === "in" ? "labelIn" : "labelOut", {
          time: timeText ?? "",
        })}
      />
    </Stack>
  );
};

/** 平板 / 手機的出勤卡片:上班、下班有照片的各一個圖示(時間寫在卡片那一行文字裡)。 */
export const CardPhotos = ({
  row,
}: {
  row: {
    punches: readonly Punch[];
    clockIn?: string | null;
    clockOut?: string | null;
  };
}) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const text = useAttendanceText();
  const items = (
    [
      ["in", row.clockIn],
      ["out", row.clockOut],
    ] as const
  ).flatMap(([type, at]) => {
    const punch = photoPunchOf(row.punches, type, at);
    return punch === null ? [] : [{ type, punch, time: text.time(at) ?? "" }];
  });
  if (items.length === 0) {
    return null;
  }
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
      {items.map((item) => (
        <PunchPhotoButton
          key={item.type}
          punch={item.punch}
          label={t(item.type === "in" ? "labelIn" : "labelOut", {
            time: item.time,
          })}
        />
      ))}
    </Stack>
  );
};
