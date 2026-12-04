import { describe, expect, it } from "@jest/globals";

import {
  type DecodedImage,
  type ImageCodec,
  ImageCompressError,
  compressImage,
  renamedFor,
  scaledSize,
} from "./image-compress";

interface Call {
  width: number;
  height: number;
  mimeType: string;
  quality: number;
}

/** 假的編碼器:輸出大小 = 面積 × 品質 × 係數(只為了驗「先降品質、再縮邊」的順序)。 */
const fakeCodec = (
  image: DecodedImage,
  bytesPerPixel: number,
): { codec: ImageCodec; calls: Call[]; released: () => boolean } => {
  const calls: Call[] = [];
  let released = false;
  return {
    calls,
    released: () => released,
    codec: {
      decode: () => Promise.resolve(image),
      encode: (_image, size, mimeType, quality) => {
        calls.push({ ...size, mimeType, quality });
        const bytes = Math.round(
          size.width * size.height * quality * bytesPerPixel,
        );
        return Promise.resolve(new Blob([new Uint8Array(bytes)]));
      },
      release: () => {
        released = true;
      },
    },
  };
};

const photo = new File([new Uint8Array(10)], "IMG_0001.HEIC", {
  type: "image/heic",
});

describe("compressImage(底座共用的上傳前圖片壓縮)", () => {
  it("等比縮到最長邊、不放大", () => {
    expect(scaledSize(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(scaledSize(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(scaledSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("副檔名跟著輸出檔型", () => {
    expect(renamedFor("IMG_0001.HEIC", "image/jpeg")).toBe("IMG_0001.jpg");
    expect(renamedFor("a.png", "image/webp")).toBe("a.webp");
    expect(renamedFor("", "image/jpeg")).toBe("image.jpg");
  });

  it("放得下就用第一次的結果:縮到最長邊、用起始品質、輸出 JPEG", async () => {
    const { codec, calls, released } = fakeCodec(
      { width: 4032, height: 3024 },
      0.1,
    );
    const result = await compressImage(
      photo,
      { maxEdge: 1600, quality: 0.8, maxBytes: 2 * 1024 * 1024 },
      codec,
    );
    expect(calls).toEqual([
      { width: 1600, height: 1200, mimeType: "image/jpeg", quality: 0.8 },
    ]);
    expect(result.type).toBe("image/jpeg");
    expect(result.name).toBe("IMG_0001.jpg");
    expect(released()).toBe(true);
  });

  it("超過上限:先降品質到下限,再縮邊", async () => {
    const { codec, calls } = fakeCodec({ width: 2000, height: 1000 }, 1);
    // 1000×500 × 0.5 = 250,000;上限 200,000 → 品質降到 0.5 還不夠,邊縮成 800 才放得下
    await compressImage(
      photo,
      { maxEdge: 1000, quality: 0.7, maxBytes: 200_000 },
      codec,
    );
    expect(
      calls.map((call) => [call.width, Number(call.quality.toFixed(1))]),
    ).toEqual([
      [1000, 0.7],
      [1000, 0.6],
      [1000, 0.5],
      [800, 0.5],
    ]);
  });

  it("解碼不了(如桌機瀏覽器的 HEIC)→ ImageCompressError decode", async () => {
    const codec: ImageCodec = {
      decode: () => Promise.reject(new Error("unsupported")),
      encode: () => Promise.resolve(new Blob()),
    };
    await expect(
      compressImage(photo, { maxEdge: 1600, quality: 0.8, maxBytes: 1 }, codec),
    ).rejects.toEqual(new ImageCompressError("decode"));
  });

  it("怎麼縮都放不下 → ImageCompressError too-large", async () => {
    const { codec } = fakeCodec({ width: 4000, height: 4000 }, 1000);
    await expect(
      compressImage(photo, { maxEdge: 1600, quality: 0.8, maxBytes: 1 }, codec),
    ).rejects.toMatchObject({ reason: "too-large" });
  });
});
