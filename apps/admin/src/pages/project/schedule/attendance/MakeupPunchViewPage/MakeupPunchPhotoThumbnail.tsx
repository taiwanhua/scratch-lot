import { useTranslations } from "use-intl";

import { MAKEUP_PUNCH_FIELD_KEYS } from "@repo/domain/project/schedule-settings";
import { useFormSubmissionAttachmentUrlQuery } from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Link } from "@repo/ui/link";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";

/**
 * 補打卡申請檢視 / 審核頁的「照片」(Figma SC-30;客戶回饋 2026-12 M-7、W2):照片是申請單的附件,
 * 進頁面就向 api 要短效讀取網址(`formSubmissionAttachmentUrl`,看得到這一欄才簽)顯示縮圖;點縮圖在新分頁看原圖。
 */
export const MakeupPunchPhotoThumbnail = ({
  submissionId,
  name,
}: {
  submissionId: string;
  /** 照片的檔名;null = 沒附照片 */
  name: string | null;
}) => {
  const t = useTranslations("admin.schedule.attendance.makeup");
  const { session } = useSession();
  const query = useFormSubmissionAttachmentUrlQuery(
    session.client,
    { id: submissionId, fieldKey: MAKEUP_PUNCH_FIELD_KEYS.photo },
    { enabled: name !== null, staleTime: 0, gcTime: 0, retry: false },
  );

  if (name === null) {
    return (
      <Typography variant="body2" color="textSecondary">
        {t("photoNone")}
      </Typography>
    );
  }
  if (query.isError) {
    return (
      <Typography variant="caption" color="error">
        {t("photoOpenFailed")}
      </Typography>
    );
  }
  const url = query.data?.formSubmissionAttachmentUrl.url ?? null;
  if (url === null) {
    return (
      <Typography variant="body2" color="textSecondary">
        {t("photoLoading")}
      </Typography>
    );
  }
  return (
    <Link
      href={url}
      target="_blank"
      rel="noopener"
      aria-label={t("photoView")}
      data-makeup-photo-thumbnail
    >
      <Box
        sx={{
          display: "inline-block",
          borderRadius: 1,
          overflow: "hidden",
          border: 1,
          borderColor: "divider",
          "& img": {
            display: "block",
            width: 120,
            height: 120,
            objectFit: "cover",
          },
        }}
      >
        <img src={url} alt={name} />
      </Box>
    </Link>
  );
};
