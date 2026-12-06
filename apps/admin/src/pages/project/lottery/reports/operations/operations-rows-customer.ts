/** 營運報表的交班申報、客戶代墊款區塊(專案規格 10.5、11.2;接在 6 銀行後面)。 */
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

/** 扣掉的列是負數(0 不寫成 −0)。 */
const minus = (amount: number) => (amount === 0 ? 0 : -amount);

/**
 * 交班申報(客戶回饋 2026-12 X7;L-2):期間內第一次送出、期末那一刻有效的那一次交班結帳的第 ③ 步申報合計
 * (和 5a 交班差額同口徑)。電腦型、運彩、代墊 / 應付客戶都已算進那一班的應有現金;不另列在 5b。
 */
export const shiftDeclaredSection = (
  store: OperationsStore,
  t: T,
): SheetSection => {
  const declared = store.shiftDeclared;
  const item = (key: string) =>
    t(`admin.lotteryReports.operations.shiftDeclared.${key}`);
  return {
    title: t("admin.lotteryReports.operations.blocks.shiftDeclared"),
    description: t(
      "admin.lotteryReports.operations.descriptions.shiftDeclared",
      { count: declared.checkoutCount },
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
    ],
    rows: [
      line({ item: item("computerSales"), amount: declared.computerSales }),
      line({
        item: item("computerRedemptions"),
        amount: minus(declared.computerRedemptions),
      }),
      totalLine({
        item: item("computerNet"),
        amount: declared.computerSales - declared.computerRedemptions,
      }),
      line({ item: item("giftTotal"), amount: minus(declared.giftTotal) }),
      line({ item: item("sportsBalance"), amount: declared.sportsBalance }),
      line({
        item: item("advance"),
        count: declared.advanceCount,
        amount: minus(declared.advanceAmount),
      }),
      line({
        item: item("payable"),
        count: declared.payableCount,
        amount: declared.payableAmount,
      }),
      totalLine({
        item: item("total"),
        amount:
          declared.computerSales -
          declared.computerRedemptions -
          declared.giftTotal +
          declared.sportsBalance -
          declared.advanceAmount +
          declared.payableAmount,
      }),
    ],
    footnotes: [t("admin.lotteryReports.operations.footnotes.shiftDeclared")],
  };
};

/**
 * 銀未兌(客戶回饋 2026-12 B9):期間內登記 / 沖正 / 已領獎(筆數、給客戶的金額)+ 期末未領獎。
 * 登記時從銀行扣款的那一筆也在「銀行」區塊的「銀未兌」類型;這裡是銀未兌本身的角度。
 */
export const unredeemedPrizeSection = (
  store: OperationsStore,
  t: T,
): SheetSection => {
  const prizes = store.unredeemedPrizes;
  return {
    title: t("admin.lotteryReports.operations.blocks.unredeemedPrizes"),
    description: t(
      "admin.lotteryReports.operations.descriptions.unredeemedPrizes",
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
    ],
    rows: [
      line({
        item: t("admin.lotteryReports.operations.unredeemedPrizes.registered"),
        count: prizes.registered.count,
        amount: prizes.registered.amount,
      }),
      line({
        item: t("admin.lotteryReports.operations.unredeemedPrizes.reversed"),
        count: prizes.reversed.count,
        amount: prizes.reversed.amount,
      }),
      line({
        item: t("admin.lotteryReports.operations.unredeemedPrizes.claimed"),
        count: prizes.claimed.count,
        amount: prizes.claimed.amount,
      }),
      totalLine({
        item: t(
          "admin.lotteryReports.operations.unredeemedPrizes.unclaimedAtEnd",
        ),
        count: prizes.unclaimedAtEnd.count,
        amount: prizes.unclaimedAtEnd.amount,
      }),
    ],
    footnotes: [
      t("admin.lotteryReports.operations.footnotes.unredeemedPrizes"),
    ],
  };
};
