import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import {
  ACCOUNTS_KEY,
  CUSTOMER_ADVANCE_SOURCE,
  CUSTOMER_ADVANCE_TYPES,
  type CustomerAdvanceSource,
  type CustomerAdvanceType,
} from "@repo/domain/project/lottery-accounts";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";

export const LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION =
  "lottery_customer_advance_transactions";

/**
 * 客戶代墊款交易(專案規格 10.5)。**只新增**:記錯用沖正(同類型、同金額,`reversalOf` 指向原交易)。
 * 登記人 / 時間 = 基礎欄位 `createdBy` / `createdAt`。
 *
 * - 代墊 / 應付客戶:交班結帳**核准時**記(`source = checkout`,`checkoutId`);時間 = 送出交班的時間(X6)
 * - 收回 / 支付客戶:看板記(`source = board`),同一個交易寫一筆現金流水(`cashMovementId`);
 *   沖正時那筆流水一起沖正
 * - 沖正發生在那一班送出交班之後 → `postCloseOf` = 那一班(C3,比照事後更正)
 */
@Schema({
  collection: LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION,
  timestamps: true,
})
export class LotteryCustomerAdvanceTransaction {
  /** 分店(= 帳戶的分店)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  orgId!: Types.ObjectId;

  /** 帳戶(`lottery_customer_advance_accounts`)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  accountId!: Types.ObjectId;

  /** 發生時間(時點)。 */
  @Prop({ type: Date, required: true })
  occurredAt!: Date;

  /** 類型(沖正的那一筆沿用原交易的類型)。 */
  @Prop({ type: String, required: true, enum: CUSTOMER_ADVANCE_TYPES })
  type!: CustomerAdvanceType;

  /** 金額(正整數)。 */
  @Prop({ type: Number, required: true })
  amount!: number;

  /** 從哪裡來:交班結帳 / 看板。 */
  @Prop({
    type: String,
    required: true,
    enum: Object.values(CUSTOMER_ADVANCE_SOURCE),
  })
  source!: CustomerAdvanceSource;

  /** 收銀點與班次(交班結帳那一班、看板當班)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  cashPointId!: Types.ObjectId | null;

  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  shiftId!: Types.ObjectId | null;

  /** 交班結帳單(`source = checkout`)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  checkoutId!: Types.ObjectId | null;

  /** 一起寫的現金流水(`source = board`;沖正的那一筆指向沖正流水)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  cashMovementId!: Types.ObjectId | null;

  /** 沖正的那一筆指向原交易(一筆交易只能被沖正一次:唯一索引)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  reversalOf!: Types.ObjectId | null;

  /** 沖正發生在那一班送出交班之後 → 那一班(C3)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, default: null })
  postCloseOf!: Types.ObjectId | null;

  /** 備註(交班結帳那一列的備註、看板的備註;沖正原因也寫在這裡)。 */
  @Prop({ type: String, default: null })
  note!: string | null;

  /** 模組 key(plugin 宣告;本表固定 `accounts`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryCustomerAdvanceTransactionSchema =
  SchemaFactory.createForClass(LotteryCustomerAdvanceTransaction);

LotteryCustomerAdvanceTransactionSchema.index({ orgId: 1, occurredAt: 1 });
LotteryCustomerAdvanceTransactionSchema.index({ accountId: 1, occurredAt: 1 });
LotteryCustomerAdvanceTransactionSchema.index({ checkoutId: 1 });
LotteryCustomerAdvanceTransactionSchema.index(
  { reversalOf: 1 },
  {
    unique: true,
    partialFilterExpression: { reversalOf: { $type: "objectId" } },
  },
);
LotteryCustomerAdvanceTransactionSchema.plugin(baseFieldsPlugin);
LotteryCustomerAdvanceTransactionSchema.plugin(tenantScopePlugin, {
  moduleData: true,
});
LotteryCustomerAdvanceTransactionSchema.path("moduleKey").default(ACCOUNTS_KEY);
