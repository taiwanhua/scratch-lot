import { unredeemedPrizeAmountsOf } from "@repo/domain/project/lottery-accounts";

import { ImageCompressError } from "@/lib/base/image-compress";

/** 不扣款(扣款帳戶選填)。 */
export const NO_ACCOUNT = "";

export const isIntegerText = (text: string, min: number): boolean => {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(value) && value >= min;
};

/** 照片壓縮 / 上傳失敗 → 欄位下的原因(讀不出圖片 / 壓不進 2MB / 上傳失敗)。 */
export const photoErrorKeyOf = (error: unknown): string => {
  if (!(error instanceof ImageCompressError)) {
    return "unredeemedPrizes.photo.uploadFailed";
  }
  return error.reason === "decode"
    ? "unredeemedPrizes.photo.decodeFailed"
    : "unredeemedPrizes.photo.tooLarge";
};

export interface AmountsText {
  prizeAmount: string;
  incomeTax: string;
  stampTax: string;
  payoutAmount: string;
}

/** 中獎金額改了 → 稅額、給客戶金額回到系統算的(B5;各自四捨五入到元)。 */
export const amountsTextOf = (prizeText: string): AmountsText => {
  const system = unredeemedPrizeAmountsOf(Number(prizeText.trim()));
  const blank = !isIntegerText(prizeText, 1);
  return {
    prizeAmount: prizeText,
    incomeTax: blank ? "" : String(system.incomeTax),
    stampTax: blank ? "" : String(system.stampTax),
    payoutAmount: blank ? "" : String(system.payout),
  };
};

/**
 * 扣款金額(使用者 2026-12-04 定):選了扣款帳戶才檢查;0 < 扣款金額 ≤ 給客戶金額的整數。
 * 給客戶金額本身不對時由那一欄報錯,這裡只看扣款金額是不是正整數。
 */
export const isDebitAmountInvalid = (
  debitText: string,
  payoutText: string,
): boolean => {
  if (!isIntegerText(debitText, 1)) {
    return true;
  }
  return isIntegerText(payoutText, 1) && Number(debitText) > Number(payoutText);
};
