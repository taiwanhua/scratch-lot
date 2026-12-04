/**
 * 客戶代墊款帳戶與交易的規則(專案規格 10.5;正本 `docs/modules/project/accounts.md`「客戶代墊款」)。
 *
 * - 一位客戶一個帳戶,帳戶名 = 客戶名;帳戶歸屬一家分店、不跨店共用(C1)
 * - 交易只新增:代墊 / 收回 / 應付客戶 / 支付客戶;記錯用沖正(同類型、`reversalOf` 指向原交易)
 * - 交易只從交班結帳(代墊、應付客戶,核准時記)與看板(收回、支付)進來;帳戶管理只能沖正(C2)
 * - 餘額 = 代墊 + 支付 − 收回 − 應付;正數 = 客戶欠店、負數 = 店欠客戶
 */

/** 帳戶狀態:使用中 / 停用(停用的不出現在交班與看板的選單)。 */
export const CUSTOMER_ADVANCE_ACCOUNT_STATUS = {
  active: "active",
  inactive: "inactive",
} as const;

export type CustomerAdvanceAccountStatus =
  (typeof CUSTOMER_ADVANCE_ACCOUNT_STATUS)[keyof typeof CUSTOMER_ADVANCE_ACCOUNT_STATUS];

export const CUSTOMER_ADVANCE_ACCOUNT_STATUSES: readonly CustomerAdvanceAccountStatus[] =
  Object.values(CUSTOMER_ADVANCE_ACCOUNT_STATUS);

/** 欄位長度上限(字)。 */
export const CUSTOMER_ADVANCE_LIMITS = {
  name: 50,
  phone: 30,
  note: 1000,
} as const;

/** 交易類型。 */
export const CUSTOMER_ADVANCE_TYPE = {
  /** 代墊(交班結帳):客戶的錢店先墊 → 客戶欠店 + */
  advance: "advance",
  /** 收回(看板 [客戶代墊款收回]):客戶還錢 → 客戶欠店 − */
  collect: "collect",
  /** 應付客戶(交班結帳):錢在抽屜但其實是客戶的 → 店欠客戶 + */
  payable: "payable",
  /** 支付客戶(看板 [支付客戶運動彩金]):付給客戶 → 店欠客戶 − */
  payout: "payout",
} as const;

export type CustomerAdvanceType =
  (typeof CUSTOMER_ADVANCE_TYPE)[keyof typeof CUSTOMER_ADVANCE_TYPE];

export const CUSTOMER_ADVANCE_TYPES: readonly CustomerAdvanceType[] =
  Object.values(CUSTOMER_ADVANCE_TYPE);

/** 交班結帳第 ③ 步「客戶代墊款」一列的方向:代墊 / 應付客戶(就是交易類型)。 */
export const CHECKOUT_ADVANCE_DIRECTIONS = [
  CUSTOMER_ADVANCE_TYPE.advance,
  CUSTOMER_ADVANCE_TYPE.payable,
] as const;

export type CheckoutAdvanceDirection =
  (typeof CHECKOUT_ADVANCE_DIRECTIONS)[number];

/** 交易從哪裡來:交班結帳 / 看板。 */
export const CUSTOMER_ADVANCE_SOURCE = {
  checkout: "checkout",
  board: "board",
} as const;

export type CustomerAdvanceSource =
  (typeof CUSTOMER_ADVANCE_SOURCE)[keyof typeof CUSTOMER_ADVANCE_SOURCE];

/** 一筆交易對帳戶餘額的影響(正 = 客戶欠店增加);沖正的那一筆影響相反。 */
export function customerAdvanceEffectOf(row: {
  type: CustomerAdvanceType;
  amount: number;
  reversalOf?: unknown;
}): number {
  const sign =
    row.type === CUSTOMER_ADVANCE_TYPE.advance ||
    row.type === CUSTOMER_ADVANCE_TYPE.payout
      ? 1
      : -1;
  const reversed = row.reversalOf !== null && row.reversalOf !== undefined;
  return (reversed ? -sign : sign) * row.amount;
}

/** 帳戶餘額(交易加總;正 = 客戶欠店、負 = 店欠客戶)。 */
export function customerAdvanceBalanceOf(
  rows: readonly {
    type: CustomerAdvanceType;
    amount: number;
    reversalOf?: unknown;
  }[],
): number {
  return rows.reduce((sum, row) => sum + customerAdvanceEffectOf(row), 0);
}

/** 餘額的意思:客戶欠店 / 店欠客戶 / 結清。 */
export type CustomerAdvanceBalanceSide =
  "customer_owes" | "store_owes" | "settled";

export function customerAdvanceBalanceSideOf(
  balance: number,
): CustomerAdvanceBalanceSide {
  if (balance > 0) {
    return "customer_owes";
  }
  return balance < 0 ? "store_owes" : "settled";
}

/** 交易對抽屜應有的影響(交班結帳的那兩種;沖正相反):代墊 −、應付客戶 +。 */
export function checkoutAdvanceCashOf(row: {
  direction: CheckoutAdvanceDirection;
  amount: number;
}): number {
  return row.direction === CUSTOMER_ADVANCE_TYPE.advance
    ? -row.amount
    : row.amount;
}

/** 支付客戶的上限:目前「店欠客戶」的金額(M-2;餘額 ≥ 0 = 0)。 */
export function customerPayoutLimitOf(balance: number): number {
  return Math.max(0, -balance);
}
