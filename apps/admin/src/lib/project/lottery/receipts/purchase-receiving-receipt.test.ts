import { describe, expect, it } from "@jest/globals";
import { createTranslator } from "use-intl";

import { composeProjectMessages } from "@repo/i18n";
import { projectPublic } from "@repo/project-config/public";

import {
  PURCHASING_RECEIPTS_I18N,
  type PurchaseReceivingReceiptInput,
  segmentDisplayOf,
} from "./purchase-receiving-receipt";
import { RECEIPT_KINDS } from "./receipt-kinds";
import { type ReceiptTranslator, receiptLinesOf } from "./receipt-layout";

/** 真的字典(與畫面同一份):單據上的字就是租戶會看到的字。 */
const messages = composeProjectMessages({
  brandName: projectPublic.brand.name,
  frontMetadata: projectPublic.front.metadata,
})["zh-TW"];
const tRoot = createTranslator({ locale: "zh-TW", messages });
const t: ReceiptTranslator = (key, values) =>
  tRoot(`${PURCHASING_RECEIPTS_I18N}.${key}` as never, values as never);

const NOW = "2026-12-04T06:05:00.000Z";
const HEADER = { tenantName: "好運彩券行", time: "2026-12-04 14:05" };

/** 進貨單 P-0040:5164 兩本整本 + 056700 的零散兩段(#061–100 這次點收、#001–010 還沒到)。 */
const purchase: PurchaseReceivingReceiptInput = {
  submissionId: "doc-p40",
  serialNo: "P-0040",
  branchId: "org-store",
  branchName: "中山店",
  dealerLabel: "陳志明 12345678",
  groups: [
    {
      gameCode: "5164",
      gameName: "發大財",
      rows: [
        { rowId: "r1", bookNo: "0056529", received: true },
        { rowId: "r2", bookNo: "0056530", received: true },
        {
          rowId: "r3",
          bookNo: "0056700",
          received: true,
          scattered: { ticketNos: "061-100", tickets: 40 },
        },
        {
          rowId: "r4",
          bookNo: "0056700",
          received: false,
          scattered: { ticketNos: "001-010", tickets: 10 },
        },
      ],
    },
  ],
  batch: { batchId: "b1", no: 1, rowIds: ["r1", "r2", "r3"] },
  url: null,
};

describe("進貨點收單的零散列(2026-12 客戶回饋 P8;58mm)", () => {
  it("本數欄與標題列分開寫本與張;整本印本號區段,零散一段一行「本號 #061–100(40 張)」", () => {
    const lines = receiptLinesOf(
      RECEIPT_KINDS["purchase-receiving"].layoutOf(purchase, t, NOW),
      HEADER,
    );
    expect(lines.slice(7, 17)).toEqual([
      "第 1 次點收(2 本 + 40 張)",
      "[表頭] 遊戲 | 本數 | 點收",
      "5164 發大財 | 2 本 + 40 張 | 3 / 4",
      "本號:056529~056530",
      "056700 #061–100(40 張)",
      "----",
      "尚未到的本(0 本 + 10 張)",
      "5164 發大財 | 0 本 + 10 張",
      "056700 #001–010(10 張)",
      "----",
    ]);
  });

  it("張號區段的顯示:`061-100` → `#061–100`、單張 `#071`、沒有 = 空", () => {
    expect(segmentDisplayOf("061-100")).toBe("#061–100");
    expect(segmentDisplayOf("071")).toBe("#071");
    expect(segmentDisplayOf("")).toBe("");
  });
});
