/**
 * 合格銷售(詞彙表「合格銷售(合格 / 不合格 / 不確定)」;專案規格 7.3、6.2):一本在某家分店能不能合法賣。
 * 分店對應的乙類,它的共同銷售人包含這本的批購甲類 = 合格;不包含 = 不合格;分店沒有對應乙類,
 * 或本沒有批購甲類(期初建檔沒填)= 不確定。依現在的關係判斷,不看經銷商狀態。
 */
export const SALE_ELIGIBILITIES = [
  "qualified",
  "unqualified",
  "unknown",
] as const;
export type SaleEligibility = (typeof SALE_ELIGIBILITIES)[number];

export const isSaleEligibility = (value: unknown): value is SaleEligibility =>
  typeof value === "string" &&
  (SALE_ELIGIBILITIES as readonly string[]).includes(value);

/** 標籤色(看板卡片、庫存列表):合格成功色、不合格錯誤色、不確定一般色。 */
export const SALE_ELIGIBILITY_TONES = {
  qualified: "success",
  unqualified: "error",
  unknown: "grey",
} as const satisfies Record<SaleEligibility, "success" | "error" | "grey">;

/**
 * @param dealerId 本的批購甲類;沒有 = null
 * @param coSellerIds 分店對應乙類的共同銷售人(甲類 id);分店沒有對應乙類 = null
 */
export function saleEligibilityOf(
  dealerId: string | null,
  coSellerIds: ReadonlySet<string> | null,
): SaleEligibility {
  if (dealerId === null || coSellerIds === null) {
    return "unknown";
  }
  return coSellerIds.has(dealerId) ? "qualified" : "unqualified";
}
