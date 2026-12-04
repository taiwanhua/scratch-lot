import { type AdminError, parseAdminError } from "@/lib/base/errors";

/**
 * 帳戶管理會收到的業務錯誤(GQL-04;正本 `docs/modules/project/accounts.md`「錯誤碼」)。
 * `VALIDATION_FAILED` 依 `extensions.reason` 再細分;文案在 `admin.lotteryAccounts.errors.<code>`。
 */
export type AccountsErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "BANK_ACCOUNT_DUPLICATE"
  | "BANK_ACCOUNT_HAS_TRANSACTIONS"
  | "BANK_ACCOUNT_INACTIVE"
  | "ALREADY_REVERSED"
  | "SETTLEMENT_UNKNOWN"
  | "SETTLEMENT_NOTHING_DUE"
  | "BANK_ACCOUNT_NOT_USABLE"
  | "NO_OPEN_SHIFT"
  | "CASH_POINT_NOT_AT_BRANCH"
  | "AMOUNT_EXCEEDS_VAULT"
  | "PERIOD_CLOSE_INVALID"
  | "PERIOD_NOT_ENDED"
  | "PERIOD_ALREADY_CLOSED"
  | "PERIOD_OUT_OF_ORDER"
  | "PERIOD_SHIFTS_NOT_CLOSED"
  | "PERIOD_PENDING_DOCUMENTS"
  | "RENUMBER_REQUIRED"
  | "CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE"
  | "CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS"
  | "UNREDEEMED_PRIZE_CLAIMED"
  | "UNREDEEMED_PRIZE_NOT_UNCLAIMED"
  | "UNREDEEMED_PRIZE_PHOTO_INVALID"
  | "TICKET_CODE_INVALID"
  | "TICKET_CODE_NEEDS_BACK"
  | "TICKET_ALREADY_REDEEMED"
  | "PERIOD_CLOSED"
  | "UNEXPECTED";

export type AccountsError = AdminError<AccountsErrorCode, never>;

const CODES = ["FORBIDDEN", "NOT_FOUND", "VALIDATION_FAILED"] as const;

const REASON_CODES: readonly AccountsErrorCode[] = [
  "BANK_ACCOUNT_DUPLICATE",
  "BANK_ACCOUNT_HAS_TRANSACTIONS",
  "BANK_ACCOUNT_INACTIVE",
  "ALREADY_REVERSED",
  "SETTLEMENT_UNKNOWN",
  "SETTLEMENT_NOTHING_DUE",
  "BANK_ACCOUNT_NOT_USABLE",
  "NO_OPEN_SHIFT",
  "CASH_POINT_NOT_AT_BRANCH",
  // 收付從小金庫付現超過小金庫應有(與出庫同一個判斷,文案同店面)
  "AMOUNT_EXCEEDS_VAULT",
  // 關帳(規格 10.4)
  "PERIOD_CLOSE_INVALID",
  "PERIOD_NOT_ENDED",
  "PERIOD_ALREADY_CLOSED",
  "PERIOD_OUT_OF_ORDER",
  "PERIOD_SHIFTS_NOT_CLOSED",
  "PERIOD_PENDING_DOCUMENTS",
  // 關帳第四項:設「必須」的張數店月底沒補點編號(張數店規格第 10 節)
  "RENUMBER_REQUIRED",
  // 客戶代墊款帳戶(規格 10.5)
  "CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE",
  "CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS",
  // 銀未兌(客戶回饋 2026-12 B5–B7;票號鎖與店面兌獎共用)
  "UNREDEEMED_PRIZE_CLAIMED",
  "UNREDEEMED_PRIZE_NOT_UNCLAIMED",
  "UNREDEEMED_PRIZE_PHOTO_INVALID",
  "TICKET_CODE_INVALID",
  "TICKET_CODE_NEEDS_BACK",
  "TICKET_ALREADY_REDEEMED",
  "PERIOD_CLOSED",
];

export const accountsErrorOf = (error: unknown): AccountsError =>
  parseAdminError<Exclude<AccountsErrorCode, "UNEXPECTED">, never>(error, {
    codes: CODES,
    refine: (code, reason) =>
      code === "VALIDATION_FAILED" &&
      typeof reason === "string" &&
      (REASON_CODES as readonly string[]).includes(reason)
        ? (reason as Exclude<AccountsErrorCode, "UNEXPECTED">)
        : undefined,
  });
