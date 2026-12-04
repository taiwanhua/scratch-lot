/**
 * 上傳前的圖片壓縮(底座共用;尺寸、品質、大小上限都由使用方傳入,這裡不寫死任何用途的值)。
 *
 * 做法:解碼(照 EXIF 方向轉正)→ 等比縮到最長邊不超過 `maxEdge` → 以 `mimeType` 重新編碼
 * (JPEG 時透明處補白底)→ 超過 `maxBytes` 先逐步降品質、再逐步縮邊,直到放得下。
 * 重新編碼也順便丟掉原檔的 EXIF(含 GPS)。
 *
 * 解碼不了的檔(多數瀏覽器不能解 HEIC;iOS Safari 由相機 / 相簿選圖時會先轉成 JPEG)
 * 拋 `ImageCompressError("decode")`,壓不進上限拋 `ImageCompressError("too-large")`,由使用方提示。
 */

export interface ImageCompressOptions {
  /** 最長邊上限(px);原圖比它小就不放大。 */
  maxEdge: number;
  /** 起始編碼品質(0–1)。 */
  quality: number;
  /** 壓縮後的大小上限(bytes;通常 = 該上傳用途的上限)。 */
  maxBytes: number;
  /** 輸出檔型(預設 `image/jpeg`)。 */
  mimeType?: "image/jpeg" | "image/webp";
  /** 降品質的下限(預設 0.5);再壓不下就改縮邊。 */
  minQuality?: number;
}

export type ImageCompressFailure = "decode" | "too-large";

export class ImageCompressError extends Error {
  constructor(readonly reason: ImageCompressFailure) {
    super(`Image compress failed: ${reason}`);
    this.name = "ImageCompressError";
  }
}

/** 解碼後的圖(瀏覽器是 `ImageBitmap`;測試換成假的)。 */
export interface DecodedImage {
  width: number;
  height: number;
}

/** 解碼與編碼(瀏覽器實作是 `browserImageCodec`;單元測試注入假的,jsdom 不會畫 canvas)。 */
export interface ImageCodec<TImage extends DecodedImage = DecodedImage> {
  decode(file: Blob): Promise<TImage>;
  encode(
    image: TImage,
    size: { width: number; height: number },
    mimeType: string,
    quality: number,
  ): Promise<Blob>;
  release?(image: TImage): void;
}

const QUALITY_STEP = 0.1;
const EDGE_STEP = 0.8;
const MAX_ATTEMPTS = 12;
const DEFAULT_MIN_QUALITY = 0.5;

/** 等比縮到最長邊不超過 `maxEdge`(不放大;至少 1px)。 */
export const scaledSize = (
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } => {
  const longest = Math.max(width, height);
  if (longest <= maxEdge) {
    return { width, height };
  }
  const ratio = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
};

const EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

/** `IMG_0001.HEIC` → `IMG_0001.jpg`(檔名照原本的,副檔名跟著輸出檔型)。 */
export const renamedFor = (name: string, mimeType: string): string => {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name || "image";
  return `${stem}.${EXTENSIONS[mimeType] ?? "jpg"}`;
};

/** 壓縮一張圖,回新的 `File`(檔型 = `mimeType`)。 */
export const compressImage = async <TImage extends DecodedImage>(
  file: File,
  options: ImageCompressOptions,
  codec: ImageCodec<TImage>,
): Promise<File> => {
  const mimeType = options.mimeType ?? "image/jpeg";
  const minQuality = options.minQuality ?? DEFAULT_MIN_QUALITY;
  let image: TImage;
  try {
    image = await codec.decode(file);
  } catch {
    throw new ImageCompressError("decode");
  }
  try {
    let edge = Math.min(options.maxEdge, Math.max(image.width, image.height));
    let quality = options.quality;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const size = scaledSize(image.width, image.height, edge);
      const blob = await codec.encode(image, size, mimeType, quality);
      if (blob.size <= options.maxBytes) {
        return new File([blob], renamedFor(file.name, mimeType), {
          type: mimeType,
          lastModified: file.lastModified,
        });
      }
      if (quality - QUALITY_STEP >= minQuality - 1e-9) {
        quality -= QUALITY_STEP;
      } else {
        edge = Math.floor(edge * EDGE_STEP);
      }
    }
    throw new ImageCompressError("too-large");
  } finally {
    codec.release?.(image);
  }
};

/** 瀏覽器的解碼 / 編碼:`createImageBitmap`(照 EXIF 轉正)+ canvas `toBlob`。 */
export const browserImageCodec: ImageCodec<ImageBitmap> = {
  decode: (file) => createImageBitmap(file, { imageOrientation: "from-image" }),
  encode: (image, size, mimeType, quality) =>
    new Promise<Blob>((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (context === null) {
        reject(new ImageCompressError("decode"));
        return;
      }
      if (mimeType === "image/jpeg") {
        // JPEG 沒有透明:透明處補白底,不然會變黑
        context.fillStyle = "#fff";
        context.fillRect(0, 0, size.width, size.height);
      }
      context.drawImage(image, 0, 0, size.width, size.height);
      canvas.toBlob(
        (blob) => {
          if (blob === null) {
            reject(new ImageCompressError("decode"));
          } else {
            resolve(blob);
          }
        },
        mimeType,
        quality,
      );
    }),
  release: (image) => {
    image.close();
  },
};
