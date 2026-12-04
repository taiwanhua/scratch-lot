import {
  type ReceiptLayout,
  type ReceiptTranslator,
  qrOf,
  receiptMoney,
} from "./receipt-layout";
import { type CashMovementReceiptBase, noteBlocks } from "./store-receipts";

export interface CustomerCashReceiptInput extends CashMovementReceiptBase {
  cashPointName: string;
  /** 客戶代墊款帳戶名(客戶名稱) */
  customerName: string;
}

/**
 * 客戶代墊款收回單 / 支付客戶運動彩金單(規格第 12 章、10.5;Figma ST-12e / ST-12f):看板寫入成功時自動印。
 * 分店、收銀點、客戶、方向(外部 → 抽屜 / 抽屜 → 外部)、金額;QR 連到即時現金帳那一筆;簽名欄 經手人、客戶。
 */
export const customerCashReceiptOf = (
  kind: "customerCollect" | "customerPayout",
  input: CustomerCashReceiptInput,
  t: ReceiptTranslator,
  now: string,
): ReceiptLayout => ({
  title: t(`${kind}.title`),
  documentNo: "",
  time: now,
  blocks: [
    { type: "divider" },
    { type: "row", label: t("branch"), value: input.branchName },
    { type: "row", label: t("cashPoint"), value: input.cashPointName },
    { type: "row", label: t(`${kind}.customer`), value: input.customerName },
    {
      type: "row",
      label: t("direction"),
      value: t(`${kind}.directionValue`),
    },
    ...noteBlocks(input.note, t("note")),
    {
      type: "total",
      label: t("amount"),
      value: receiptMoney(input.amount),
    },
    { type: "divider" },
  ],
  qr: qrOf(input.url, t("qrCaption")),
  signatures: [t(`${kind}.handlerSign`), t(`${kind}.customerSign`)],
});
