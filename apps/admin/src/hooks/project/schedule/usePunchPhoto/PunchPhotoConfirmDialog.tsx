import { useTranslations } from "use-intl";

import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Dialog } from "@repo/ui/dialog";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

export interface PunchPhotoConfirmDialogProps {
  /** 本機預覽網址 */
  url: string;
  /** 重拍的照片上傳中(按鈕停用) */
  isUploading: boolean;
  onCancel: () => void;
  onRetake: () => void;
  onConfirm: () => void;
}

/**
 * 打卡照片預覽(Figma SC-66):照片上傳完先給本人看一眼,[重拍] 重新選檔、[取消] 不打卡、[打卡] 才送出。
 */
export const PunchPhotoConfirmDialog = ({
  url,
  isUploading,
  onCancel,
  onRetake,
  onConfirm,
}: PunchPhotoConfirmDialogProps) => {
  const t = useTranslations("admin.schedule.mySchedule.punchPhoto");
  const isMobile = useBreakpointDown("sm");
  return (
    <Dialog
      open
      onClose={onCancel}
      fullWidth
      maxWidth="xs"
      fullScreen={isMobile}
      title={t("confirmTitle")}
      actions={
        <>
          <Button variant="text" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button variant="outlined" disabled={isUploading} onClick={onRetake}>
            {t("retake")}
          </Button>
          <Button disabled={isUploading} onClick={onConfirm}>
            {t("confirm")}
          </Button>
        </>
      }
    >
      <Stack spacing={1.5} sx={{ pt: 1 }} data-punch-photo-preview>
        <Box
          sx={{
            borderRadius: 1,
            overflow: "hidden",
            bgcolor: "action.hover",
            "& img": {
              display: "block",
              width: "100%",
              maxHeight: 360,
              objectFit: "contain",
            },
          }}
        >
          <img src={url} alt={t("previewAlt")} />
        </Box>
        <Typography variant="caption" color="textSecondary">
          {t("confirmHint")}
        </Typography>
      </Stack>
    </Dialog>
  );
};
