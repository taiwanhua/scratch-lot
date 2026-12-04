import { useState } from "react";
import { useTranslations } from "use-intl";

import { MAKEUP_PUNCH_FIELD_KEYS } from "@repo/domain/project/schedule-settings";
import { useFormSubmissionAttachmentUrlQuery } from "@repo/graphql";
import { Button } from "@repo/ui/button";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useSession } from "@/hooks/base/useSession";

/**
 * 補打卡申請檢視 / 審核頁的「照片」(客戶回饋 2026-12 M-7、W2):照片是申請單的附件,
 * 按 [查看照片] 才向 api 要短效讀取網址(`formSubmissionAttachmentUrl`,看得到這一欄才簽),在新分頁開。
 */
export const MakeupPunchPhotoLink = ({
  submissionId,
  name,
}: {
  submissionId: string;
  /** 照片的檔名;null = 沒附照片 */
  name: string | null;
}) => {
  const t = useTranslations("admin.schedule.attendance.makeup");
  const { session } = useSession();
  const [failed, setFailed] = useState(false);

  if (name === null) {
    return (
      <Typography variant="body2" color="textSecondary">
        {t("photoNone")}
      </Typography>
    );
  }

  const open = async () => {
    setFailed(false);
    try {
      const payload = await useFormSubmissionAttachmentUrlQuery.fetcher(
        session.client,
        { id: submissionId, fieldKey: MAKEUP_PUNCH_FIELD_KEYS.photo },
      )();
      window.open(
        payload.formSubmissionAttachmentUrl.url,
        "_blank",
        "noopener",
      );
    } catch {
      setFailed(true);
    }
  };

  return (
    <Stack spacing={0.5} sx={{ alignItems: "flex-end" }}>
      <Button
        variant="text"
        size="small"
        onClick={() => {
          void open();
        }}
      >
        {t("photoView")}
      </Button>
      {failed && (
        <Typography variant="caption" color="error">
          {t("photoOpenFailed")}
        </Typography>
      )}
    </Stack>
  );
};
