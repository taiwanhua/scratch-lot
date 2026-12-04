import { useState } from "react";

import { useCreateUploadUrlMutation } from "@repo/graphql";

import { useSession } from "@/hooks/base/useSession";
import {
  type ImageCompressOptions,
  browserImageCodec,
  compressImage,
} from "@/lib/base/image-compress";

/** 上傳完成的檔:物件路徑 + 原始檔名 / 大小 / 檔型(壓縮過的是壓縮後的值)。 */
export interface UploadedFile {
  path: string;
  name: string;
  size: number;
  contentType: string;
}

export interface FileUploadOptions {
  /** 給了就先壓縮再上傳(圖片用;尺寸、品質、上限由使用方決定)。 */
  compress?: ImageCompressOptions;
}

/**
 * 通用的檔案上傳(ADR-0010 的三步):選配的圖片壓縮 → `createUploadUrl` 要一張簽名上傳票
 * (用途 key 是字串,底座或專案登記的都可)→ 瀏覽器 `PUT` 直傳 bucket → 回 `UploadedFile`
 * 交給呼叫端放進自己的 mutation。壓縮失敗拋 `ImageCompressError`(解碼不了 / 壓不進上限),
 * 上傳被拒照 api 的 `UPLOAD_REJECTED` 拋出,由呼叫端提示。
 */
export const useFileUpload = () => {
  const { session } = useSession();
  const [isUploading, setIsUploading] = useState(false);
  const createUploadUrl = useCreateUploadUrlMutation(session.client);

  const upload = async (
    file: File,
    purpose: string,
    options: FileUploadOptions = {},
  ): Promise<UploadedFile> => {
    setIsUploading(true);
    try {
      const body =
        options.compress === undefined
          ? file
          : await compressImage(file, options.compress, browserImageCodec);
      const { createUploadUrl: ticket } = await createUploadUrl.mutateAsync({
        input: { purpose, contentType: body.type, size: body.size },
      });
      const response = await fetch(ticket.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": body.type },
        body,
      });
      if (!response.ok) {
        throw new Error(`Upload failed: ${String(response.status)}`);
      }
      return {
        path: ticket.objectPath,
        name: body.name,
        size: body.size,
        contentType: body.type,
      };
    } finally {
      setIsUploading(false);
    }
  };

  return { upload, isUploading };
};
