import { type ReactNode, useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";

import {
  PUNCH_PHOTO_COMPRESS,
  PUNCH_PHOTO_UPLOAD_PURPOSE,
} from "@repo/domain/project/schedule-settings";

import { type UploadedFile, useFileUpload } from "@/hooks/base/useFileUpload";
import { useSnackbar } from "@/hooks/base/useMutationFeedback";
import { ImageCompressError } from "@/lib/base/image-compress";

import { PunchPhotoConfirmDialog } from "./PunchPhotoConfirmDialog";

/** 選好照片、上傳完之後要做的事(拿到的檔帶進打卡或表單)。 */
type AfterUpload = (photo: UploadedFile) => void;

interface Preview {
  photo: UploadedFile;
  /** 本機預覽網址(`URL.createObjectURL`;關掉或換一張時釋放) */
  url: string;
}

export interface PunchPhotoOptions {
  /**
   * 上傳完先開預覽對話框([重拍] / [打卡]),按 [打卡] 才往下做(SC-66);預設開。
   * 補打卡申請的照片欄自己顯示選好的檔,不用確認。
   */
  confirm?: boolean;
}

export interface PunchPhoto {
  /**
   * 打卡前先選照片:`required` = 這家店的規則「打卡需上傳照片」開著 → 開選檔視窗,壓縮、上傳完
   * (`confirm` 開著時再經預覽對話框確認)呼叫 `then(photo)`;沒開 → 直接 `then(null)`(不附照片)。
   */
  request: (
    required: boolean,
    then: (photo: UploadedFile | null) => void,
  ) => void;
  /** 照片壓縮 / 上傳中(打卡按鈕一起停用) */
  isUploading: boolean;
  /** 隱藏的選檔欄(`accept="image/*"`;手機會給拍照或相簿)與預覽對話框,放在使用的元件裡 */
  input: ReactNode;
}

/**
 * 打卡照片(客戶回饋 2026-12 第 7 節):我的班表的 [打上班卡] [打下班卡]、「沒有排班」區塊、刮刮樂開班視窗的
 * [打卡]、補打卡申請的「照片」共用。照片先用底座的壓縮工具壓成最長邊 1600px、品質 0.8、上限 2MB
 * (`PUNCH_PHOTO_COMPRESS`)再上傳:打卡用上傳用途 `PUNCH_PHOTO`,補打卡申請用表單附件 `FORM_ATTACHMENT`
 * (`purpose`)。讀不出圖片 / 壓不進上限 / 上傳失敗都提示,且不往下做。
 * 打卡(`confirm`)上傳完開預覽對話框(Figma SC-66):[重拍] 重新選、[取消] 不打卡、[打卡] 才送出。
 */
export const usePunchPhoto = (
  purpose: string = PUNCH_PHOTO_UPLOAD_PURPOSE,
  { confirm = true }: PunchPhotoOptions = {},
): PunchPhoto => {
  const t = useTranslations("admin.schedule.mySchedule.punchPhoto");
  const showSnackbar = useSnackbar();
  const { upload, isUploading } = useFileUpload();
  const inputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<AfterUpload | null>(null);
  const confirmThen = useRef<AfterUpload | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  useEffect(
    () => () => {
      if (preview !== null) {
        URL.revokeObjectURL(preview.url);
      }
    },
    [preview],
  );

  const uploadPicked = async (file: File, then: AfterUpload) => {
    try {
      const photo = await upload(file, purpose, {
        compress: PUNCH_PHOTO_COMPRESS,
      });
      if (!confirm) {
        then(photo);
        return;
      }
      confirmThen.current = then;
      setPreview({ photo, url: URL.createObjectURL(file) });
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

  const pick = (then: AfterUpload) => {
    pending.current = then;
    inputRef.current?.click();
  };

  const close = () => {
    confirmThen.current = null;
    setPreview(null);
  };

  const input = (
    <>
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
      {preview === null ? null : (
        <PunchPhotoConfirmDialog
          url={preview.url}
          isUploading={isUploading}
          onCancel={close}
          onRetake={() => {
            const then = confirmThen.current;
            if (then !== null) {
              pick(then);
            }
          }}
          onConfirm={() => {
            const then = confirmThen.current;
            const photo = preview.photo;
            close();
            then?.(photo);
          }}
        />
      )}
    </>
  );

  return {
    request: (required, then) => {
      if (!required) {
        then(null);
        return;
      }
      pick(then);
    },
    isUploading,
    input,
  };
};
