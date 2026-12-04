import { useRef } from "react";
import { useTranslations } from "use-intl";

import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

export interface UnredeemedPrizePhotoFieldProps {
  /** 選好的照片的本機預覽網址;null = 還沒選 */
  previewUrl: string | null;
  isUploading: boolean;
  error: string | undefined;
  onPick: (file: File) => void;
}

/**
 * 銀未兌的中獎刮刮樂照片(Figma AC-11a):還沒選 → [拍照] / [選照片];選了 → 縮圖 + [重拍] / [換一張]。
 * [拍照] / [重拍] 在手機直接開相機(`capture`),[選照片] / [換一張] 開相簿或檔案。
 */
export const UnredeemedPrizePhotoField = ({
  previewUrl,
  isUploading,
  error,
  onPick,
}: UnredeemedPrizePhotoFieldProps) => {
  const t = useTranslations("admin.lotteryAccounts.unredeemedPrizes");
  const cameraRef = useRef<HTMLInputElement>(null);
  const albumRef = useRef<HTMLInputElement>(null);
  const hiddenInput = (ref: typeof cameraRef, kind: "camera" | "album") => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      hidden
      {...(kind === "camera" ? { capture: "environment" } : {})}
      data-prize-photo-input={kind}
      onChange={(event) => {
        const file = event.target.files?.[0] ?? null;
        // 同一張再選一次也要觸發 change
        event.target.value = "";
        if (file !== null) {
          onPick(file);
        }
      }}
    />
  );
  const hasPhoto = previewUrl !== null;
  return (
    <Stack spacing={0.75} data-prize-photo>
      {hiddenInput(cameraRef, "camera")}
      {hiddenInput(albumRef, "album")}
      <Typography
        variant="subtitle2"
        component="p"
        color={error === undefined ? undefined : "error"}
      >
        {t("fields.photo")}
      </Typography>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
        {hasPhoto ? (
          <Box
            sx={{
              borderRadius: 1,
              overflow: "hidden",
              border: 1,
              borderColor: "divider",
              flexShrink: 0,
              "& img": {
                display: "block",
                width: 96,
                height: 96,
                objectFit: "cover",
              },
            }}
          >
            <img src={previewUrl} alt={t("photo.previewAlt")} />
          </Box>
        ) : null}
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: "wrap" }}>
          <Button
            variant="outlined"
            size="small"
            disabled={isUploading}
            onClick={() => cameraRef.current?.click()}
          >
            {hasPhoto ? t("photo.retake") : t("photo.take")}
          </Button>
          <Button
            variant="text"
            size="small"
            disabled={isUploading}
            onClick={() => albumRef.current?.click()}
          >
            {hasPhoto ? t("photo.replace") : t("photo.pick")}
          </Button>
        </Stack>
      </Stack>
      <Typography
        variant="caption"
        color={error === undefined ? "textSecondary" : "error"}
      >
        {error ?? (isUploading ? t("photo.uploading") : t("photo.hint"))}
      </Typography>
    </Stack>
  );
};
