import { useTranslations } from "use-intl";

import { Button } from "@repo/ui/button";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { usePunchPhoto } from "@/hooks/project/schedule/usePunchPhoto/usePunchPhoto";
import { UploadPurpose } from "@/lib/base/upload-purpose";

import type { MakeupPunchPhoto } from "./makeup-punch-form";

interface MakeupPunchPhotoFieldProps {
  photo: MakeupPunchPhoto | null;
  /** 那家店的規則「打卡需上傳照片」開著(M-7) */
  required: boolean;
  /** 送出前檢查沒過(必填沒附) */
  hasError: boolean;
  onChange: (photo: MakeupPunchPhoto | null) => void;
}

/**
 * 補打卡申請的「照片」(客戶回饋 2026-12 M-7、W2):選照片 → 壓縮(同打卡照片)→ 存成申請單的附件
 * (`FORM_ATTACHMENT`);核准後產生的打卡指向同一個檔。店的規則開著時必填,否則選填。
 */
export const MakeupPunchPhotoField = ({
  photo,
  required,
  hasError,
  onChange,
}: MakeupPunchPhotoFieldProps) => {
  const t = useTranslations("admin.schedule.attendance.makeup");
  const picker = usePunchPhoto(UploadPurpose.FormAttachment, {
    confirm: false,
  });

  let note = required ? t("photoRequiredHint") : t("photoHint");
  if (picker.isUploading) {
    note = t("photoUploading");
  }
  if (hasError) {
    note = t("photoRequired");
  }

  return (
    <Stack spacing={0.5} data-makeup-photo>
      {picker.input}
      <Typography variant="subtitle2" component="p">
        {required ? `${t("photo")} *` : t("photo")}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        {photo === null ? null : (
          <Typography variant="body2">{photo.name}</Typography>
        )}
        <Button
          variant="outlined"
          size="small"
          disabled={picker.isUploading}
          onClick={() => {
            picker.request(true, (picked) => {
              if (picked !== null) {
                onChange(picked);
              }
            });
          }}
        >
          {photo === null ? t("photoPick") : t("photoReplace")}
        </Button>
        {photo !== null && (
          <Button
            variant="text"
            size="small"
            onClick={() => {
              onChange(null);
            }}
          >
            {t("photoRemove")}
          </Button>
        )}
      </Stack>
      <Typography
        variant="caption"
        color={hasError ? "error" : "textSecondary"}
      >
        {note}
      </Typography>
    </Stack>
  );
};
