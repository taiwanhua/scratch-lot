import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type ScheduleAttendancePunchFieldsFragment,
  useScheduleAttendancePunchPhotoUrlQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";
import { photoPunchOf } from "@/lib/project/schedule-attendance";

import { useAttendanceText } from "./useAttendanceText";

type Punch = ScheduleAttendancePunchFieldsFragment;

interface PhotoRow {
  userName: string;
  punches: readonly Punch[];
  clockIn?: string | null;
  clockOut?: string | null;
}

/** 一張卡的照片:點開對話框才向 api 要短效讀取網址(範圍同出勤紀錄,補打卡的照片另要讀得到申請)。 */
const PunchPhotoImage = ({ punch, alt }: { punch: Punch; alt: string }) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const { session } = useSession();
  const query = useScheduleAttendancePunchPhotoUrlQuery(
    session.client,
    { punchId: punch.id },
    { staleTime: 0, gcTime: 0 },
  );
  const url = query.data?.scheduleAttendancePunchPhotoUrl ?? null;
  if (query.isError) {
    return <Alert severity="error">{t("loadFailed")}</Alert>;
  }
  if (query.isSuccess && url === null) {
    return <Alert severity="info">{t("none")}</Alert>;
  }
  if (url === null) {
    return (
      <Typography variant="body2" color="textSecondary">
        {t("loading")}
      </Typography>
    );
  }
  return (
    <Box
      sx={{
        borderRadius: 1,
        overflow: "hidden",
        bgcolor: "action.hover",
        "& img": {
          display: "block",
          width: "100%",
          maxHeight: "60vh",
          objectFit: "contain",
        },
      }}
    >
      <img src={url} alt={alt} />
    </Box>
  );
};

/** 上班或下班那一欄:「上班 08:24」+(補打卡標記)+ 照片 +「照片 08:24 上傳」。 */
const PunchPhotoColumn = ({
  type,
  punch,
}: {
  type: "in" | "out";
  punch: Punch | null;
}) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const text = useAttendanceText();
  const punchTime = punch === null ? null : text.time(punch.at);
  const heading = t(type === "in" ? "headingIn" : "headingOut", {
    time: punchTime ?? "",
  });
  const typeLabel = t(type === "in" ? "typeIn" : "typeOut");
  const title = punch === null ? typeLabel : heading;
  return (
    <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }} data-punch-photo={type}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="subtitle2">{title}</Typography>
        {punch?.source === "makeup" ? (
          <Tag tone="primary" label={t("makeupTag")} />
        ) : null}
      </Stack>
      {punch === null ? (
        <Typography variant="body2" color="textSecondary">
          {t("noPhoto")}
        </Typography>
      ) : (
        <>
          <PunchPhotoImage punch={punch} alt={heading} />
          <Typography variant="caption" color="textSecondary">
            {t("uploadedAt", {
              time: text.time(punch.photoUploadedAt ?? punch.at) ?? "",
            })}
          </Typography>
        </>
      )}
    </Stack>
  );
};

/**
 * 出勤列的 [照片](Figma SC-12-2 / SC-68;客戶回饋 2026-12 第 7 節):那一班上班或下班的卡有照片才出現。
 * 對話框同時看上班、下班兩張照片,各標打卡時間、照片的上傳時間(壓縮後不保留拍攝時間;按鈕打卡 = 打卡寫入時間、
 * 補打卡 = 申請送出時間)與「補打卡」標記。
 */
export const PunchPhotosButton = ({ row }: { row: PhotoRow }) => {
  const t = useTranslations("admin.schedule.attendance.photo");
  const isMobile = useBreakpointDown("sm");
  const [open, setOpen] = useState(false);
  const punchIn = photoPunchOf(row.punches, "in", row.clockIn);
  const punchOut = photoPunchOf(row.punches, "out", row.clockOut);
  if (punchIn === null && punchOut === null) {
    return null;
  }
  const close = () => {
    setOpen(false);
  };
  return (
    <>
      <Button
        variant="text"
        size="small"
        data-punch-photos={row.userName}
        onClick={() => {
          setOpen(true);
        }}
      >
        {t("button")}
      </Button>
      {open ? (
        <Dialog
          open
          onClose={close}
          title={t("title", { name: row.userName })}
          fullWidth
          maxWidth="md"
          fullScreen={isMobile}
          actions={<Button onClick={close}>{t("close")}</Button>}
        >
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={2}
            sx={{ pt: 1 }}
          >
            <PunchPhotoColumn type="in" punch={punchIn} />
            <PunchPhotoColumn type="out" punch={punchOut} />
          </Stack>
        </Dialog>
      ) : null}
    </>
  );
};
