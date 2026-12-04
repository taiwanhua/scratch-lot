import { type ReactNode, useRef } from "react";
import { useTranslations } from "use-intl";

import {
  PUNCH_PHOTO_COMPRESS,
  PUNCH_PHOTO_UPLOAD_PURPOSE,
} from "@repo/domain/project/schedule-settings";

import { type UploadedFile, useFileUpload } from "@/hooks/base/useFileUpload";
import { useSnackbar } from "@/hooks/base/useMutationFeedback";
import { ImageCompressError } from "@/lib/base/image-compress";

/** 選好照片、上傳完之後要做的事(拿到的檔帶進打卡或表單)。 */
type AfterUpload = (photo: UploadedFile) => void;

export interface PunchPhoto {
  /**
   * 打卡前先選照片:`required` = 這家店的規則「打卡需上傳照片」開著 → 開選檔視窗,壓縮、上傳完再呼叫
   * `then(photo)`;沒開 → 直接 `then(null)`(不附照片)。
   */
  request: (
    required: boolean,
    then: (photo: UploadedFile | null) => void,
  ) => void;
  /** 照片壓縮 / 上傳中(打卡按鈕一起停用) */
  isUploading: boolean;
  /** 隱藏的選檔欄(`accept="image/*"`;手機會給拍照或相簿),放在使用的元件裡 */
  input: ReactNode;
}

/**
 * 打卡照片(客戶回饋 2026-12 第 7 節):我的班表的 [打上班卡] [打下班卡]、「沒有排班」區塊、刮刮樂開班視窗的
 * [打卡]、補打卡申請的「照片」共用。照片先用底座的壓縮工具壓成最長邊 1600px、品質 0.8、上限 2MB
 * (`PUNCH_PHOTO_COMPRESS`)再上傳:打卡用上傳用途 `PUNCH_PHOTO`,補打卡申請用表單附件 `FORM_ATTACHMENT`
 * (`purpose`)。讀不出圖片 / 壓不進上限 / 上傳失敗都提示,且不往下做。
 */
export const usePunchPhoto = (
  purpose: string = PUNCH_PHOTO_UPLOAD_PURPOSE,
): PunchPhoto => {
  const t = useTranslations("admin.schedule.mySchedule.punchPhoto");
  const showSnackbar = useSnackbar();
  const { upload, isUploading } = useFileUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<AfterUpload | null>(null);

  const uploadPicked = async (file: File, then: AfterUpload) => {
    try {
      then(await upload(file, purpose, { compress: PUNCH_PHOTO_COMPRESS }));
    } catch (error) {
      if (error instanceof ImageCompressError) {
        showSnackbar(
          "error",
          error.reason === "decode" ? t("decodeFailed") : t("tooLarge"),
        );
        return;
      }
      showSnackbar("error", t("uploadFailed"));
    }
  };

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      hidden
      data-punch-photo-input
      onChange={(event) => {
        const file = event.target.files?.[0] ?? null;
        const then = pending.current;
        pending.current = null;
        // 同一張照片再選一次也要觸發 change
        event.target.value = "";
        if (file !== null && then !== null) {
          void uploadPicked(file, then);
        }
      }}
    />
  );

  return {
    request: (required, then) => {
      if (!required) {
        then(null);
        return;
      }
      pending.current = then;
      inputRef.current?.click();
    },
    isUploading,
    input,
  };
};
