import { Injectable } from "@nestjs/common";
import { Types } from "mongoose";

import {
  REDEMPTION_STATUS,
  TICKET_EVENT_TYPE,
  countStoreRedemptionPostCloseOf,
  registeredRedemptionsOf,
} from "@repo/domain/project/lottery";
import {
  CASH_MOVEMENT_TYPE,
  CUSTOMER_ADVANCE_SOURCE,
  CUSTOMER_ADVANCE_TYPE,
  checkoutAdvanceCashOf,
} from "@repo/domain/project/lottery-accounts";

import type { OperatorContext } from "../../../database/operator-context";
import {
  LotteryCashMovementsRepository,
  LotteryCustomerAdvanceTransactionsRepository,
} from "../../database/lottery-accounts/lottery-accounts.repositories";
import { LotteryCheckoutsRepository } from "../../database/lottery-checkouts/lottery-checkouts.repository";
import { LotteryTicketEventsRepository } from "../../database/lottery-inventory/lottery-inventory.repository";
import { LotteryRedemptionsRepository } from "../../database/lottery-redemptions/lottery-redemptions.repository";

/**
 * 事後更正的原因類別(規格 6.12「報表依原因彙總」):兌獎(撤銷 / 撤銷並重新登記)、盤點補登、
 * 退貨退款(撤銷售出申請)、現金更正(現金更正單)、客戶代墊款(交班後沖正,C3);其他張數事件(目前沒有)歸 `other`。
 */
export const POST_CLOSE_CATEGORIES = [
  "redemption",
  "stocktake",
  "refund",
  "cashCorrection",
  "customerAdvance",
  "other",
] as const;
export type PostCloseCategory = (typeof POST_CLOSE_CATEGORIES)[number];

/** 一筆事後更正:指向哪一班、對那一班抽屜的影響(帶正負號)、什麼時候記的。 */
export interface PostCloseRow {
  shiftId: string;
  category: PostCloseCategory;
  amount: number;
  recordedAt: Date;
}

/** 找哪些事後更正:指向這些班的(任何時候記的),或某家店某段期間記的(指向哪一班都算)。 */
export type PostCloseMatch =
  | { shiftIds: readonly Types.ObjectId[] }
  | { orgId: Types.ObjectId; from: Date; to: Date };

const CORRECTION_TYPES: ReadonlySet<string> = new Set([
  CASH_MOVEMENT_TYPE.correctionIncrease,
  CASH_MOVEMENT_TYPE.correctionDecrease,
]);

const CUSTOMER_CASH_TYPES: ReadonlySet<string> = new Set([
  CASH_MOVEMENT_TYPE.customerAdvanceCollect,
  CASH_MOVEMENT_TYPE.customerPayout,
]);

/**
 * 事後更正逐筆讀出(規格 6.12;三個來源與交班結帳的 `ticketEventsPostCloseNet` / `CashLedgerService.postCloseNet` /
 * `redemptionPostCloseNet` 同一套規則,這裡多記類別與記錄時間,給報表依原因彙總、分出前期更正):
 *
 * - 張數事件 `postCloseOf`:增加 +、減少 −(盤點補登售出 = `stocktake`)
 * - 現金流水 `postCloseOf`:流入抽屜 +、流出 −(退貨退款 = `refund`、現金更正 = `cashCorrection`)
 * - 客戶代墊款(C3):看板收回 / 支付的沖正走現金流水(上一條,類別 `customerAdvance`);交班結帳記的代墊 / 應付客戶
 *   在交班後沖正 → 代墊的沖正 +、應付客戶的沖正 −(`lottery_customer_advance_transactions` 的 `postCloseOf`,沒有現金流水)
 * - 兌獎:交班後登記的(`postCloseOf`)−、交班後撤銷的(`revokePostCloseOf` 且已撤銷)+
 * - 兌獎,張數店(結帳單有兌獎合計;客戶回饋 2026-12、M-1):不逐筆記,改記一列「超過兌獎合計的部分」
 *   (`countStoreRedemptionPostCloseOf`;沒超過 = 不記),見 `countStoreRedemptionRows`
 *
 * 讀取用呼叫端的讀取身分(報表是租戶邊界、條件已釘分店 / 班)。
 */
@Injectable()
export class PostCloseCorrections {
  constructor(
    private readonly events: LotteryTicketEventsRepository,
    private readonly movements: LotteryCashMovementsRepository,
    private readonly redemptions: LotteryRedemptionsRepository,
    private readonly checkouts: LotteryCheckoutsRepository,
    private readonly customerAdvances: LotteryCustomerAdvanceTransactionsRepository,
  ) {}

  async rowsOf(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    if ("shiftIds" in match && match.shiftIds.length === 0) {
      return [];
    }
    const [events, movements, redemptions, advances] = await Promise.all([
      this.eventRows(reader, match),
      this.movementRows(reader, match),
      this.redemptionRowsOf(reader, match),
      this.customerAdvanceRows(reader, match),
    ]);
    return [...events, ...movements, ...redemptions, ...advances];
  }

  /** 交班結帳記的代墊 / 應付客戶在交班後沖正(C3):代墊的沖正 +(那一班應有該多)、應付客戶的沖正 −。 */
  private async customerAdvanceRows(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    const filter =
      "shiftIds" in match
        ? { postCloseOf: { $in: [...match.shiftIds] } }
        : {
            orgId: match.orgId,
            occurredAt: { $gte: match.from, $lt: match.to },
            postCloseOf: { $ne: null },
          };
    const rows = await this.customerAdvances.findMany(
      reader,
      { ...filter, source: CUSTOMER_ADVANCE_SOURCE.checkout },
      { select: "postCloseOf type amount occurredAt" },
    );
    return rows.map((row) => ({
      shiftId: String(row.postCloseOf),
      category: "customerAdvance",
      amount: -checkoutAdvanceCashOf({
        direction:
          row.type === CUSTOMER_ADVANCE_TYPE.payable ? "payable" : "advance",
        amount: row.amount,
      }),
      recordedAt: row.occurredAt,
    }));
  }

  private async eventRows(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    const filter =
      "shiftIds" in match
        ? { postCloseOf: { $in: [...match.shiftIds] } }
        : {
            orgId: match.orgId,
            at: { $gte: match.from, $lt: match.to },
            postCloseOf: { $ne: null },
          };
    const rows = await this.events.findMany(
      reader,
      { ...filter, cashEffect: { $in: ["increase", "decrease"] } },
      { select: "postCloseOf type cashEffect amount at" },
    );
    return rows.map((row) => ({
      shiftId: String(row.postCloseOf),
      category:
        row.type === TICKET_EVENT_TYPE.saleStocktake ? "stocktake" : "other",
      amount: row.cashEffect === "increase" ? row.amount : -row.amount,
      recordedAt: row.at,
    }));
  }

  private async movementRows(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    const filter =
      "shiftIds" in match
        ? { postCloseOf: { $in: [...match.shiftIds] } }
        : {
            orgId: match.orgId,
            occurredAt: { $gte: match.from, $lt: match.to },
            postCloseOf: { $ne: null },
          };
    const rows = await this.movements.findMany(
      reader,
      { ...filter, $or: [{ from: "drawer" }, { to: "drawer" }] },
      { select: "postCloseOf type from to amount occurredAt" },
    );
    return rows.map((row) => {
      let category: PostCloseCategory = "other";
      if (row.type === CASH_MOVEMENT_TYPE.refund) {
        category = "refund";
      } else if (CORRECTION_TYPES.has(row.type)) {
        category = "cashCorrection";
      } else if (CUSTOMER_CASH_TYPES.has(row.type)) {
        category = "customerAdvance";
      }
      return {
        shiftId: String(row.postCloseOf),
        category,
        amount: row.to === "drawer" ? row.amount : -row.amount,
        recordedAt: row.occurredAt,
      };
    });
  }

  /**
   * 兌獎的事後更正:逐筆讀出後,張數店的班(結帳單有兌獎合計)整班換成一列(M-1):
   * 期間內的金額 = 期末那一刻的累計更正 − 期初那一刻的累計更正(指定班 = 到現在的累計);
   * 累計更正 = `countStoreRedemptionPostCloseOf(合計, 結帳時已登記 − 交班後撤銷 + 交班後補登)`,不是逐筆相加
   * (撤銷沒超過合計就不算更正)。記錄時間取那一班期間內最後一筆。
   */
  private async redemptionRowsOf(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    const rows = await this.redemptionRows(reader, match);
    const shiftIds = [...new Set(rows.map((row) => row.shiftId))];
    if (shiftIds.length === 0) {
      return rows;
    }
    const checkouts = await this.checkouts.findMany(
      reader,
      {
        shiftId: { $in: shiftIds.map((id) => new Types.ObjectId(id)) },
        redemptionTotal: { $ne: null },
      },
      { select: "shiftId redemptionTotal expectedItems" },
    );
    if (checkouts.length === 0) {
      return rows;
    }
    const totals = new Map(
      checkouts.map((checkout) => [
        String(checkout.shiftId),
        {
          total: checkout.redemptionTotal ?? 0,
          registered: registeredRedemptionsOf(checkout.expectedItems),
        },
      ]),
    );
    // 張數店的班:讀那一班所有的兌獎事後更正(不限期間),算累計
    const history = await this.redemptionRows(reader, {
      shiftIds: [...totals.keys()].map((id) => new Types.ObjectId(id)),
    });
    const synthetic = [...totals.entries()].flatMap(
      ([shiftId, facts]): PostCloseRow[] => {
        const own = history.filter((row) => row.shiftId === shiftId);
        const inMatch = rows.filter((row) => row.shiftId === shiftId);
        const amount = countStoreRedemptionRows(facts, own, match);
        const recordedAt = new Date(
          Math.max(...inMatch.map((row) => row.recordedAt.getTime())),
        );
        return amount === 0
          ? []
          : [{ shiftId, category: "redemption", amount, recordedAt }];
      },
    );
    return [...rows.filter((row) => !totals.has(row.shiftId)), ...synthetic];
  }

  /** 這些班所有的兌獎事後更正逐筆(不換成張數店的一列;給報表算期末那一刻歸在那一班的已登記)。 */
  async redemptionHistoryOf(
    reader: OperatorContext,
    shiftIds: readonly Types.ObjectId[],
  ): Promise<PostCloseRow[]> {
    return shiftIds.length === 0
      ? []
      : this.redemptionRows(reader, { shiftIds });
  }

  private async redemptionRows(
    reader: OperatorContext,
    match: PostCloseMatch,
  ): Promise<PostCloseRow[]> {
    const added =
      "shiftIds" in match
        ? { postCloseOf: { $in: [...match.shiftIds] } }
        : {
            orgId: match.orgId,
            redeemedAt: { $gte: match.from, $lt: match.to },
            postCloseOf: { $ne: null },
          };
    const revoked =
      "shiftIds" in match
        ? { revokePostCloseOf: { $in: [...match.shiftIds] } }
        : {
            orgId: match.orgId,
            revokedAt: { $gte: match.from, $lt: match.to },
            revokePostCloseOf: { $ne: null },
          };
    const rows = await this.redemptions.findMany(
      reader,
      { $or: [added, revoked] },
      {
        select:
          "orgId prizeAmount status redeemedAt revokedAt postCloseOf revokePostCloseOf",
      },
    );
    const inMatch = (at: Date | null, shiftId: Types.ObjectId | null) => {
      if (shiftId === null || at === null) {
        return false;
      }
      if ("shiftIds" in match) {
        return match.shiftIds.some((id) => id.equals(shiftId));
      }
      return at >= match.from && at < match.to;
    };
    return rows.flatMap((row): PostCloseRow[] => {
      const result: PostCloseRow[] = [];
      if (inMatch(row.redeemedAt, row.postCloseOf)) {
        result.push({
          shiftId: String(row.postCloseOf),
          category: "redemption",
          amount: -row.prizeAmount,
          recordedAt: row.redeemedAt,
        });
      }
      if (
        row.status === REDEMPTION_STATUS.revoked &&
        row.revokedAt !== null &&
        inMatch(row.revokedAt, row.revokePostCloseOf)
      ) {
        result.push({
          shiftId: String(row.revokePostCloseOf),
          category: "redemption",
          amount: row.prizeAmount,
          recordedAt: row.revokedAt,
        });
      }
      return result;
    });
  }
}

/**
 * 張數店一班的兌獎事後更正(M-1):`history` 是那一班所有的兌獎事後更正逐筆(撤銷 +、補登 −);
 * 累計到某一刻的更正 = `countStoreRedemptionPostCloseOf(合計, 結帳時已登記 − 那一刻前的逐筆淨額)`。
 * 指定班 = 到現在的累計;期間 = 期末累計 − 期初累計。
 */
export function countStoreRedemptionRows(
  facts: { total: number; registered: number },
  history: readonly PostCloseRow[],
  match: PostCloseMatch,
): number {
  const cumulativeAt = (before: Date | null) =>
    countStoreRedemptionPostCloseOf(
      facts.total,
      facts.registered -
        history
          .filter((row) => before === null || row.recordedAt < before)
          .reduce((sum, row) => sum + row.amount, 0),
    );
  if ("shiftIds" in match) {
    return cumulativeAt(null);
  }
  return cumulativeAt(match.to) - cumulativeAt(match.from);
}

/** 依類別彙總(類別順序固定、0 筆的不列)。 */
export function postCloseByCategory(
  rows: readonly PostCloseRow[],
): { category: PostCloseCategory; count: number; amount: number }[] {
  return POST_CLOSE_CATEGORIES.flatMap((category) => {
    const matched = rows.filter((row) => row.category === category);
    return matched.length === 0
      ? []
      : [
          {
            category,
            count: matched.length,
            amount: matched.reduce((sum, row) => sum + row.amount, 0),
          },
        ];
  });
}
