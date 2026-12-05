import { useState } from "react";

import {
  type CheckoutAdvanceRow,
  type CheckoutDeclared,
  checkoutDeclaredProblemsOf,
} from "@repo/domain/project/lottery";
import type { CheckoutAdvanceDirection } from "@repo/domain/project/lottery-accounts";

/** 畫面上的一列客戶代墊款(金額是輸入框的文字;`key` 給 React 用)。 */
export interface CheckoutAdvanceInput {
  key: number;
  accountId: string;
  direction: CheckoutAdvanceDirection;
  amount: string;
  note: string;
}

export type DeclaredMoneyField =
  | "computerSales"
  | "computerRedemptions"
  | "giftTotal"
  | "sportsBalance";

/** 輸入框文字 → 數字:空白 = 0;不是整數照原樣交給檢查(`checkoutDeclaredProblemsOf`)。 */
const moneyOf = (text: string): number => {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : Number(trimmed);
};

const textOf = (value: number | undefined): string =>
  value === undefined || value === 0 ? "" : String(value);

/**
 * 交班第 ③ 步申報的畫面狀態(客戶回饋 2026-12;Figma ST-18-2):電腦型總銷售 / 總兌獎、這一班贈送總金額、運動彩券現金結餘
 * (可負數)、客戶代墊款列。空白當 0;`problems` = 欄位 key(和 api 同一套檢查)。
 * `preview` 給應有現金即時試算:不合格的數字當 0、沒選帳戶或金額不對的列不算。
 */
export const useCheckoutDeclared = (initial: CheckoutDeclared | undefined) => {
  const [money, setMoney] = useState<Record<DeclaredMoneyField, string>>(
    () => ({
      computerSales: textOf(initial?.computerSales),
      computerRedemptions: textOf(initial?.computerRedemptions),
      giftTotal: textOf(initial?.giftTotal),
      sportsBalance: textOf(initial?.sportsBalance),
    }),
  );
  const [rows, setRows] = useState<CheckoutAdvanceInput[]>(() =>
    (initial?.customerAdvances ?? []).map((row, index) => ({
      key: index,
      accountId: row.accountId,
      direction: row.direction,
      amount: String(row.amount),
      note: row.note ?? "",
    })),
  );
  const [nextKey, setNextKey] = useState(rows.length);

  const advances: CheckoutAdvanceRow[] = rows.map((row) => ({
    accountId: row.accountId,
    direction: row.direction,
    amount: moneyOf(row.amount),
    note: row.note.trim() === "" ? null : row.note.trim(),
  }));
  const value: CheckoutDeclared = {
    computerSales: moneyOf(money.computerSales),
    computerRedemptions: moneyOf(money.computerRedemptions),
    giftTotal: moneyOf(money.giftTotal),
    sportsBalance: moneyOf(money.sportsBalance),
    customerAdvances: advances,
  };
  const problems = checkoutDeclaredProblemsOf(value);
  const has = (key: string) => problems.includes(key);
  const safe = (key: DeclaredMoneyField) => (has(key) ? 0 : value[key]);
  const preview: CheckoutDeclared = {
    computerSales: safe("computerSales"),
    computerRedemptions: safe("computerRedemptions"),
    giftTotal: safe("giftTotal"),
    sportsBalance: safe("sportsBalance"),
    customerAdvances: advances.filter(
      (_row, index) =>
        !has(`customerAdvances.${String(index)}.accountId`) &&
        !has(`customerAdvances.${String(index)}.amount`),
    ),
  };

  return {
    money,
    setMoney: (field: DeclaredMoneyField, text: string) => {
      setMoney((before) => ({ ...before, [field]: text }));
    },
    rows,
    addRow: () => {
      setRows((before) => [
        ...before,
        {
          key: nextKey,
          accountId: "",
          direction: "advance",
          amount: "",
          note: "",
        },
      ]);
      setNextKey((key) => key + 1);
    },
    updateRow: (
      key: number,
      patch: Partial<Omit<CheckoutAdvanceInput, "key">>,
    ) => {
      setRows((before) =>
        before.map((row) => (row.key === key ? { ...row, ...patch } : row)),
      );
    },
    removeRow: (key: number) => {
      setRows((before) => before.filter((row) => row.key !== key));
    },
    value,
    preview,
    problems,
    ready: problems.length === 0,
  };
};

export type CheckoutDeclaredFlow = ReturnType<typeof useCheckoutDeclared>;
