import { describe, expect, it } from "@jest/globals";

import {
  BANK_TRANSACTION_TYPE,
  MANUAL_BANK_TRANSACTION_TYPES,
  fixedDirectionOf,
  unredeemedPrizeAmountsOf,
  unredeemedPrizeClaimDefaultOf,
} from ".";

describe("銀未兌的稅額(B5)", () => {
  it("超過 5,000:所得稅 20%、印花稅 0.4%,各自四捨五入到元", () => {
    expect(unredeemedPrizeAmountsOf(10_000)).toEqual({
      incomeTax: 2000,
      stampTax: 40,
      payout: 7960,
    });
    // 5,001 × 0.2 = 1,000.2 → 1,000;5,001 × 0.004 = 20.004 → 20
    expect(unredeemedPrizeAmountsOf(5001)).toEqual({
      incomeTax: 1000,
      stampTax: 20,
      payout: 3981,
    });
    // 各自進位:12,345 × 0.2 = 2,469;12,345 × 0.004 = 49.38 → 49
    expect(unredeemedPrizeAmountsOf(12_345)).toEqual({
      incomeTax: 2469,
      stampTax: 49,
      payout: 9827,
    });
    // 0.5 進位:5,125 × 0.004 = 20.5 → 21
    expect(unredeemedPrizeAmountsOf(5125).stampTax).toBe(21);
  });

  it("5,000 以下不扣稅;不是正整數 → 全 0", () => {
    expect(unredeemedPrizeAmountsOf(5000)).toEqual({
      incomeTax: 0,
      stampTax: 0,
      payout: 5000,
    });
    expect(unredeemedPrizeAmountsOf(0)).toEqual({
      incomeTax: 0,
      stampTax: 0,
      payout: 0,
    });
    expect(unredeemedPrizeAmountsOf(10.5).payout).toBe(0);
  });

  it("[已領獎] 入帳金額的預設 = 中獎金額 − 實際的稅額", () => {
    expect(
      unredeemedPrizeClaimDefaultOf({
        prizeAmount: 10_000,
        incomeTax: 1900,
        stampTax: 40,
      }),
    ).toBe(8060);
  });

  it("銀行支出「銀未兌」方向固定是支,[登記交易] 不能選", () => {
    expect(fixedDirectionOf(BANK_TRANSACTION_TYPE.unredeemedPrize)).toBe("out");
    expect(MANUAL_BANK_TRANSACTION_TYPES).not.toContain(
      BANK_TRANSACTION_TYPE.unredeemedPrize,
    );
    expect(MANUAL_BANK_TRANSACTION_TYPES).toContain(
      BANK_TRANSACTION_TYPE.redemptionIncome,
    );
  });
});
