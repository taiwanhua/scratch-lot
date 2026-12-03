/** 營運報表的客戶代墊款區塊(專案規格 10.5;接在 6 銀行後面)。 */
import type { SheetSection } from "@/lib/base/reports/excel";

import {
  CUSTOMER_ADVANCE_KEYS,
  type OperationsStore,
  type T,
  keyIn,
  line,
  numberColumn,
  textColumn,
  totalLine,
} from "./operations-row-base";

/**
 * 客戶代墊款(專案規格 10.5、11.2):期間內依類型(沖正抵掉原交易)+ 期末客戶欠店 / 店欠客戶。
 * 口徑(L-2):代墊、應付客戶與「交班申報」同一筆錢;收回、支付與「現金移動」同一筆錢,這裡是帳戶的角度。
 */
export const customerAdvanceSection = (
  store: OperationsStore,
  t: T,
): SheetSection => {
  const { customerAdvances } = store;
  return {
    title: t("admin.lotteryReports.operations.blocks.customerAdvances"),
    description: t(
      "admin.lotteryReports.operations.descriptions.customerAdvances",
    ),
    columns: [
      textColumn("item", t("admin.lotteryReports.operations.columns.item"), 22),
      numberColumn(
        "count",
        t("admin.lotteryReports.operations.columns.records"),
      ),
      numberColumn(
        "amount",
        t("admin.lotteryReports.operations.columns.amount"),
        14,
      ),
      textColumn("note", t("admin.lotteryReports.operations.columns.note"), 24),
    ],
    rows: [
      ...customerAdvances.types.map((entry) =>
        line({
          item: t(
            keyIn(
              CUSTOMER_ADVANCE_KEYS,
              entry.type,
              "admin.lotteryReports.operations.customerAdvances.advance",
            ),
          ),
          count: entry.count,
          amount: entry.amount,
          note:
            entry.reversalCount > 0
              ? t("admin.lotteryReports.operations.items.reversals", {
                  count: entry.reversalCount,
                })
              : null,
        }),
      ),
      totalLine({
        item: t(
          "admin.lotteryReports.operations.customerAdvances.customerOwes",
        ),
        amount: customerAdvances.customerOwes,
      }),
      totalLine({
        item: t("admin.lotteryReports.operations.customerAdvances.storeOwes"),
        amount: customerAdvances.storeOwes,
      }),
    ],
    footnotes: [
      t("admin.lotteryReports.operations.footnotes.customerAdvances"),
    ],
  };
};
