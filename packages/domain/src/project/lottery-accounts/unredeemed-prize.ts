/**
 * 銀未兌的規則(客戶回饋 2026-12 B5–B9、M-3;正本 `docs/modules/project/accounts.md`「銀未兌」)。
 *
 * 中獎金額超過 5,000 的刮刮樂店面不能兌(要到銀行兌),但店先把錢付給客戶,之後再拿那張去銀行領獎:
 *
 * - 登記:分店、日期、照片、中獎金額、所得稅、印花稅、給客戶金額、刮刮樂編號(選填)、扣款帳戶(選填)、備註
 * - 稅額預設照稅率**各自四捨五入到元**(B5);使用者改過也一併存系統算的值
 * - 選了扣款帳戶 → 同一個交易記一筆銀行支出「銀未兌」(金額 = 給客戶金額)
 * - [已領獎] 選入帳帳戶 → 記一筆銀行「兌獎入帳」,狀態改「已領獎」;沖正那筆入帳 → 回到「未領獎」
 * - [沖正](只限未領獎):狀態「已沖正」、扣款的那筆一起反向、刮刮樂編號的鎖釋放
 */

/** 狀態:未領獎 / 已領獎 / 已沖正。 */
export const UNREDEEMED_PRIZE_STATUS = {
  unclaimed: "unclaimed",
  claimed: "claimed",
  reversed: "reversed",
} as const;

export type UnredeemedPrizeStatus =
  (typeof UNREDEEMED_PRIZE_STATUS)[keyof typeof UNREDEEMED_PRIZE_STATUS];

export const UNREDEEMED_PRIZE_STATUSES: readonly UnredeemedPrizeStatus[] =
  Object.values(UNREDEEMED_PRIZE_STATUS);

/** 銀行交易掛銀未兌時的 `refType`(扣款「銀未兌」、領獎「兌獎入帳」都掛同一筆銀未兌)。 */
export const UNREDEEMED_PRIZE_REF_TYPE = "unredeemed-prize";

/** 中獎金額超過這個數才要扣稅(與店面兌獎上限同一個數;5,000 以下稅額預設 0)。 */
export const UNREDEEMED_PRIZE_TAX_THRESHOLD = 5000;

/** 所得稅率 20%。 */
export const UNREDEEMED_PRIZE_INCOME_TAX_RATE = 0.2;

/** 印花稅率 0.4%。 */
export const UNREDEEMED_PRIZE_STAMP_TAX_RATE = 0.004;

/** 欄位長度上限(字)。 */
export const UNREDEEMED_PRIZE_LIMITS = {
  note: 1000,
  ticketCode: 50,
  reason: 200,
} as const;

/** 銀未兌照片的上傳用途(api `project/upload-purposes.ts` 登記)。 */
export const UNREDEEMED_PRIZE_PHOTO_UPLOAD_PURPOSE = "UNREDEEMED_PRIZE_PHOTO";

/** 銀未兌照片上傳前的壓縮參數(同打卡照片:最長邊 1600px 的 JPEG、品質 0.8、上限 2MB)。 */
export const UNREDEEMED_PRIZE_PHOTO_COMPRESS = {
  maxEdge: 1600,
  quality: 0.8,
  maxBytes: 2 * 1024 * 1024,
} as const;

/** 系統算的稅額與給客戶金額。 */
export interface UnredeemedPrizeAmounts {
  incomeTax: number;
  stampTax: number;
  payout: number;
}

/**
 * 系統算的稅額(B5):超過 5,000 才扣,所得稅、印花稅**各自**四捨五入到元;給客戶金額 = 中獎金額 − 兩項稅額。
 * 不是正整數 → 全 0。
 */
export function unredeemedPrizeAmountsOf(
  prizeAmount: number,
): UnredeemedPrizeAmounts {
  if (!Number.isInteger(prizeAmount) || prizeAmount <= 0) {
    return { incomeTax: 0, stampTax: 0, payout: 0 };
  }
  const taxed = prizeAmount > UNREDEEMED_PRIZE_TAX_THRESHOLD;
  const incomeTax = taxed
    ? Math.round(prizeAmount * UNREDEEMED_PRIZE_INCOME_TAX_RATE)
    : 0;
  const stampTax = taxed
    ? Math.round(prizeAmount * UNREDEEMED_PRIZE_STAMP_TAX_RATE)
    : 0;
  return { incomeTax, stampTax, payout: prizeAmount - incomeTax - stampTax };
}

/** [已領獎] 入帳金額的預設 = 中獎金額 − 稅額(實際扣的稅,不是系統算的)。 */
export function unredeemedPrizeClaimDefaultOf(row: {
  prizeAmount: number;
  incomeTax: number;
  stampTax: number;
}): number {
  return Math.max(0, row.prizeAmount - row.incomeTax - row.stampTax);
}
