import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import { STORE_KEY } from "@repo/domain/project/lottery";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";

export const LOTTERY_TICKET_LOCKS_COLLECTION = "lottery_ticket_locks";

/** 鎖住這張刮刮樂的是哪一種紀錄:店面兌獎 / 銀未兌。 */
export const TICKET_LOCK_SOURCE = {
  redemption: "redemption",
  unredeemedPrize: "unredeemed_prize",
} as const;

export type TicketLockSource =
  (typeof TICKET_LOCK_SOURCE)[keyof typeof TICKET_LOCK_SOURCE];

export const TICKET_LOCK_SOURCES: readonly TicketLockSource[] =
  Object.values(TICKET_LOCK_SOURCE);

/**
 * 票號鎖(客戶回饋 2026-12 B7 / M-3;正本 `docs/modules/project/accounts.md`「銀未兌」與 `store.md`「兌獎」):
 * **同一張刮刮樂在整個租戶只能被兌一次**,不論是店面兌獎還是銀未兌。
 *
 * - 部分唯一索引 `(tenantId, gameCode, bookNo, ticketNo)`,只限還沒釋放的(`releasedAt` 為 null):
 *   兌獎、[撤銷並重新登記] 的新紀錄、登記銀未兌都**在同一個交易先寫鎖**,撞到 = 這張已兌過
 * - 撤銷兌獎、沖正銀未兌 → 同一個交易把那一筆鎖寫上 `releasedAt`(之後可以重新登記同一張);
 *   領獎、送兌、沖正領獎的入帳都不動鎖
 * - 別家店的刮刮樂(不是本店持有的)照樣可以登記,一樣上鎖
 *
 * 讀寫一律以租戶邊界(鎖住的人不一定看得到另一家店的紀錄)。
 */
@Schema({ collection: LOTTERY_TICKET_LOCKS_COLLECTION, timestamps: true })
export class LotteryTicketLock {
  /** 上鎖的分店(兌獎 / 銀未兌那一家)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  orgId!: Types.ObjectId;

  /** 遊戲代號 4 位。 */
  @Prop({ type: String, required: true })
  gameCode!: string;

  /** 本號 7 位。 */
  @Prop({ type: String, required: true })
  bookNo!: string;

  /** 張號 3 位。 */
  @Prop({ type: String, required: true })
  ticketNo!: string;

  /** 來源:店面兌獎 / 銀未兌。 */
  @Prop({ type: String, enum: TICKET_LOCK_SOURCES, required: true })
  source!: TicketLockSource;

  /** 來源紀錄(兌獎紀錄 / 銀未兌)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  sourceId!: Types.ObjectId;

  /** 釋放時間(撤銷兌獎 / 沖正銀未兌);null = 還鎖著。 */
  @Prop({ type: Date, default: null })
  releasedAt!: Date | null;

  /** 模組 key(plugin 宣告;兌獎 `store`、銀未兌 `accounts`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryTicketLockSchema =
  SchemaFactory.createForClass(LotteryTicketLock);

// 同一張還鎖著的只能有一筆(兌獎與銀未兌共用)
LotteryTicketLockSchema.index(
  { tenantId: 1, gameCode: 1, bookNo: 1, ticketNo: 1 },
  {
    unique: true,
    partialFilterExpression: {
      releasedAt: { $type: "null" },
      deletedAt: { $type: "null" },
    },
  },
);
// 撤銷 / 沖正時找自己那一筆
LotteryTicketLockSchema.index({ tenantId: 1, sourceId: 1 });
LotteryTicketLockSchema.plugin(baseFieldsPlugin);
LotteryTicketLockSchema.plugin(tenantScopePlugin, {
  moduleData: true,
  sharing: { mode: "private" },
});
LotteryTicketLockSchema.path("moduleKey").default(STORE_KEY);
