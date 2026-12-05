/**
 * 即時現金帳與現金流水的規則(專案規格 10.2;正本 `docs/modules/project/accounts.md`「資料」)。
 * 應有現金只由流水加總,不另存可被改寫的數字(第 17 章共通原則)。
 */

/** 錢在哪裡:收銀點抽屜 / 小金庫 / 銀行 / 外部。 */
export const CASH_PLACE = {
  drawer: "drawer",
  vault: "vault",
  bank: "bank",
  external: "external",
} as const;

export type CashPlace = (typeof CASH_PLACE)[keyof typeof CASH_PLACE];

export const CASH_PLACES: readonly CashPlace[] = Object.values(CASH_PLACE);

/** 現金流水類型(規格 10.2 表;已刪除的類型:交接、調整、開班領零用金、單據付現)。 */
export const CASH_MOVEMENT_TYPE = {
  /** 出庫:小金庫 → 抽屜(原因:開班零用金 / 補零錢 / 其他) */
  withdraw: "withdraw",
  /** 投庫:抽屜 → 小金庫 */
  deposit: "deposit",
  /** 存銀行:小金庫 → 銀行(連到銀行「存入」) */
  bankDeposit: "bank_deposit",
  /** 銀行提領:銀行 → 小金庫(帳戶管理 [登記交易] 選「提領」並選了現金去向;連到銀行「提領」) */
  bankWithdraw: "bank_withdraw",
  /** 調貨支出:抽屜或小金庫 → 外部 */
  transferOut: "transfer_out",
  /** 調貨收入:外部 → 抽屜或小金庫 */
  transferIn: "transfer_in",
  /** 批售支出:抽屜或小金庫 → 外部 */
  wholesaleOut: "wholesale_out",
  /** 批售收入:外部 → 抽屜或小金庫 */
  wholesaleIn: "wholesale_in",
  /** 進貨支出:小金庫 → 外部(進貨單扣款來源 = 小金庫,或 [付款] 選現金;規格 8.2、9,2026-12-06) */
  purchaseOut: "purchase_out",
  /** 進貨收入:外部 → 小金庫(進貨單 [收到退款] 選現金) */
  purchaseIn: "purchase_in",
  /** 兌獎入帳:外部 → 小金庫(扣款來源 = 小金庫的進貨單有兌獎剩餘;指回進貨單、不算待結清) */
  redemptionIncome: "redemption_income",
  /** 退貨退款:抽屜 → 外部 */
  refund: "refund",
  /** 現金更正(增加):外部 → 抽屜或小金庫 */
  correctionIncrease: "correction_increase",
  /** 現金更正(減少):抽屜或小金庫 → 外部 */
  correctionDecrease: "correction_decrease",
  /** 客戶代墊款收回:外部 → 抽屜(看板;同一個交易記客戶帳戶「收回」) */
  customerAdvanceCollect: "customer_advance_collect",
  /** 支付客戶運動彩金:抽屜 → 外部(看板;同一個交易記客戶帳戶「支付客戶」) */
  customerPayout: "customer_payout",
} as const;

/**
 * **交班投庫**的 `refType`(專案規格 6.9,使用者 2026-12-06 定案):交班結帳送出時寫的「投庫」(抽屜 → 小金庫,
 * 金額 = 實點 − 留給下一班;`refId` = 結帳確認申請)。清點之後才發生,**不算進那一班的抽屜應有**
 * (抽屜應有與交班的應有現金逐項都跳過它);小金庫應有、日結、報表照一般投庫算。
 */
export const CHECKOUT_HANDOVER_REF_TYPE = "checkout";

export type CashMovementType =
  (typeof CASH_MOVEMENT_TYPE)[keyof typeof CASH_MOVEMENT_TYPE];

export const CASH_MOVEMENT_TYPES: readonly CashMovementType[] =
  Object.values(CASH_MOVEMENT_TYPE);

/** 每種類型允許的「從 → 到」(沖正的那一筆兩端對調,不在此檢查)。 */
const ROUTES: Record<
  CashMovementType,
  { from: readonly CashPlace[]; to: readonly CashPlace[] }
> = {
  withdraw: { from: ["vault"], to: ["drawer"] },
  deposit: { from: ["drawer"], to: ["vault"] },
  bank_deposit: { from: ["vault"], to: ["bank"] },
  bank_withdraw: { from: ["bank"], to: ["vault"] },
  transfer_out: { from: ["drawer", "vault"], to: ["external"] },
  transfer_in: { from: ["external"], to: ["drawer", "vault"] },
  wholesale_out: { from: ["drawer", "vault"], to: ["external"] },
  wholesale_in: { from: ["external"], to: ["drawer", "vault"] },
  purchase_out: { from: ["vault"], to: ["external"] },
  purchase_in: { from: ["external"], to: ["vault"] },
  redemption_income: { from: ["external"], to: ["vault"] },
  refund: { from: ["drawer"], to: ["external"] },
  correction_increase: { from: ["external"], to: ["drawer", "vault"] },
  correction_decrease: { from: ["drawer", "vault"], to: ["external"] },
  customer_advance_collect: { from: ["external"], to: ["drawer"] },
  customer_payout: { from: ["drawer"], to: ["external"] },
};

export function isCashRouteAllowed(
  type: CashMovementType,
  from: CashPlace,
  to: CashPlace,
): boolean {
  const route = ROUTES[type];
  return route.from.includes(from) && route.to.includes(to);
}

/** 一筆流水對某個地方的影響:流入 +、流出 −、無關 0。 */
export function cashEffectOn(
  place: CashPlace,
  movement: { from: CashPlace; to: CashPlace; amount: number },
): number {
  let effect = 0;
  if (movement.to === place) {
    effect += movement.amount;
  }
  if (movement.from === place) {
    effect -= movement.amount;
  }
  return effect;
}

/** 出庫的原因(規格 10.2)。 */
export const WITHDRAW_REASONS = ["opening_float", "change", "other"] as const;

export type WithdrawReason = (typeof WITHDRAW_REASONS)[number];
