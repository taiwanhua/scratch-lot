import { GraphQLError } from "graphql";

import { PERIOD_CLOSE_REASONS } from "@repo/domain/project/lottery-accounts";

/**
 * 帳戶管理的業務錯誤(GQL-04):只用通用碼 `NOT_FOUND` / `VALIDATION_FAILED` / `FORBIDDEN`,
 * 需要細分原因時放 `extensions.reason`(正本 `docs/modules/project/accounts.md`「錯誤碼」)。
 */
export const ACCOUNTS_REASONS = {
  /** 同一租戶已有相同銀行代碼 + 帳號的帳戶 */
  accountDuplicate: "BANK_ACCOUNT_DUPLICATE",
  /** 帳戶已有交易:期初餘額、期初日期不能改,也不能刪除 */
  accountHasTransactions: "BANK_ACCOUNT_HAS_TRANSACTIONS",
  /** 帳戶已停用:不能登記交易、不能選來付款 */
  accountInactive: "BANK_ACCOUNT_INACTIVE",
  /** 這筆已經被沖正過(或本身就是沖正) */
  alreadyReversed: "ALREADY_REVERSED",
  /** 單據沒有登記收付機制 / 這一邊不存在 */
  settlementUnknown: "SETTLEMENT_UNKNOWN",
  /** 這張單據這個方向目前沒有可結清的金額(按鈕應是停用) */
  settlementNothingDue: "SETTLEMENT_NOTHING_DUE",
  /** 帳戶的使用組織不含這張單據的分店 */
  accountNotUsable: "BANK_ACCOUNT_NOT_USABLE",
  /** 現金來源沒有開著的班(抽屜) */
  noOpenShift: "NO_OPEN_SHIFT",
  /** 現金來源的抽屜不是這一邊分店的收銀點 */
  cashPointNotAtBranch: "CASH_POINT_NOT_AT_BRANCH",
  /** 作廢 / 駁回前收付淨額必須 = 0(lifecycle 守門的 code) */
  settlementNotCleared: "SETTLEMENT_NOT_CLEARED",
  /** 客戶代墊款(規格 10.5):同一家分店已有同名客戶的帳戶 */
  customerAdvanceDuplicate: "CUSTOMER_ADVANCE_ACCOUNT_DUPLICATE",
  /** 客戶代墊款帳戶已有交易:不能刪除(只能停用) */
  customerAdvanceHasTransactions: "CUSTOMER_ADVANCE_ACCOUNT_HAS_TRANSACTIONS",
  /** 交班 / 看板選的客戶代墊款帳戶停用了、或不是這家分店的 */
  customerAdvanceNotUsable: "CUSTOMER_ADVANCE_ACCOUNT_NOT_USABLE",
  /** 銀未兌(B5–B9):已領獎 → 不能沖正銀未兌 / 扣款(要先沖正那筆兌獎入帳) */
  unredeemedPrizeClaimed: "UNREDEEMED_PRIZE_CLAIMED",
  /** 銀未兌不是未領獎(已領獎 / 已沖正;兩人同時按時後到的) */
  unredeemedPrizeNotUnclaimed: "UNREDEEMED_PRIZE_NOT_UNCLAIMED",
  /** 照片不是「銀未兌照片」上傳用途簽出的路徑 */
  unredeemedPrizePhotoInvalid: "UNREDEEMED_PRIZE_PHOTO_INVALID",
  /** 刮刮樂編號看不懂(不是四種編號格式之一) */
  ticketCodeInvalid: "TICKET_CODE_INVALID",
  /** 正面編號 / 條碼對不到這家店唯一的遊戲 → 請刷背面編號 */
  ticketCodeNeedsBack: "TICKET_CODE_NEEDS_BACK",
  /** 這張已兌過(店面兌獎或銀未兌;票號鎖,B7 / M-3) */
  ticketAlreadyRedeemed: "TICKET_ALREADY_REDEEMED",
  /** 關帳(規格 10.4):月份不對、沒結束、已關、不依序、有沒結帳的班 / 審核中的單據、選到已關帳月份 */
  ...PERIOD_CLOSE_REASONS,
} as const;

export type AccountsReason =
  (typeof ACCOUNTS_REASONS)[keyof typeof ACCOUNTS_REASONS];

export function notFoundError(message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: "NOT_FOUND" } });
}

/** 輸入不合法;`fields` 讓前端把錯誤標回表單欄位,`reason` 選填。 */
export function validationError(
  message: string,
  fields: string[],
  reason?: AccountsReason,
): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: "VALIDATION_FAILED",
      fields,
      ...(reason === undefined ? {} : { reason }),
    },
  });
}

/** 收集欄位錯誤(一次回所有欄位)。 */
export class FieldErrors {
  readonly fields: string[] = [];

  add(field: string): null {
    if (!this.fields.includes(field)) {
      this.fields.push(field);
    }
    return null;
  }

  throwIfAny(message: string): void {
    if (this.fields.length > 0) {
      throw validationError(message, this.fields);
    }
  }
}

/** MongoDB 唯一索引衝突。 */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === 11_000
  );
}
