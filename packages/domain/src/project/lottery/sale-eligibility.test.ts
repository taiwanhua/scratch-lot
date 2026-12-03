import { describe, expect, it } from "@jest/globals";

import { saleEligibilityOf } from "./sale-eligibility";
import { earliestStockedAt } from "./stocked-at";

describe("合格銷售", () => {
  const coSellers = new Set(["a1", "a2"]);

  it("分店對應乙類的共同銷售人包含批購甲類 = 合格,不包含 = 不合格", () => {
    expect(saleEligibilityOf("a1", coSellers)).toBe("qualified");
    expect(saleEligibilityOf("a9", coSellers)).toBe("unqualified");
  });

  it("沒有批購甲類(期初建檔沒填)或分店沒有對應乙類 = 不確定", () => {
    expect(saleEligibilityOf(null, coSellers)).toBe("unknown");
    expect(saleEligibilityOf("a1", null)).toBe("unknown");
  });

  it("乙類沒有共同銷售人 = 不合格", () => {
    expect(saleEligibilityOf("a1", new Set())).toBe("unqualified");
  });
});

const at = (day: number) => new Date(Date.UTC(2026, 9, day));

describe("入庫時間", () => {

  it("取最早一次進到這家店的進貨、期初、調貨點收", () => {
    expect(
      earliestStockedAt(
        [
          {
            type: "transfer_in",
            at: at(10),
            toOrgId: "s1",
            transferReceiverOrgId: "s1",
          },
          { type: "purchase", at: at(5), toOrgId: "s1" },
          { type: "opening", at: at(3), toOrgId: "s2" },
        ],
        "s1",
      ),
    ).toEqual(at(5));
  });

  it("作廢退回出貨店的調入(分店不是調貨單的收貨店)不算", () => {
    expect(
      earliestStockedAt(
        [
          {
            type: "transfer_in",
            at: at(2),
            toOrgId: "s1",
            transferReceiverOrgId: "s2",
          },
          {
            type: "transfer_in",
            at: at(8),
            toOrgId: "s1",
            transferReceiverOrgId: "s1",
          },
        ],
        "s1",
      ),
    ).toEqual(at(8));
  });

  it("尋回、更正跳號等其他事件不算;都沒有 → null", () => {
    expect(
      earliestStockedAt([{ type: "recover", at: at(1), toOrgId: "s1" }], "s1"),
    ).toBeNull();
  });
});
