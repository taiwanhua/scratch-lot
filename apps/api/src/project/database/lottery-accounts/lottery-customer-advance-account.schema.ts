import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import {
  ACCOUNTS_KEY,
  CUSTOMER_ADVANCE_ACCOUNT_STATUS,
  CUSTOMER_ADVANCE_ACCOUNT_STATUSES,
  type CustomerAdvanceAccountStatus,
} from "@repo/domain/project/lottery-accounts";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";

export const LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION =
  "lottery_customer_advance_accounts";

/**
 * 客戶代墊款帳戶(專案規格 10.5;正本 `docs/modules/project/accounts.md`「客戶代墊款」)。
 *
 * - 一位客戶一個帳戶,帳戶名 = 客戶名;**歸屬一家分店、不跨店共用**(C1):`orgId` 就是那家分店,
 *   照可見範圍讀(分店看自己的、總部看全部)
 * - 餘額不存:由交易即時加總(`lottery_customer_advance_transactions`)
 * - 沒有交易才能刪除(軟刪除),有交易只能停用
 */
@Schema({
  collection: LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION,
  timestamps: true,
})
export class LotteryCustomerAdvanceAccount {
  /** 分店(帳戶歸屬;建立時選,之後不能改)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  orgId!: Types.ObjectId;

  /** 客戶名稱 = 帳戶名(50 字內);同一家分店內唯一。 */
  @Prop({ type: String, required: true })
  name!: string;

  /** 電話(選填,30 字內)。 */
  @Prop({ type: String, default: null })
  phone!: string | null;

  /** 狀態:使用中 / 停用。 */
  @Prop({
    type: String,
    enum: CUSTOMER_ADVANCE_ACCOUNT_STATUSES,
    default: CUSTOMER_ADVANCE_ACCOUNT_STATUS.active,
  })
  status!: CustomerAdvanceAccountStatus;

  /** 備註(1000 字內)。 */
  @Prop({ type: String, default: null })
  note!: string | null;

  /** 模組 key(plugin 宣告;本表固定 `accounts`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryCustomerAdvanceAccountSchema = SchemaFactory.createForClass(
  LotteryCustomerAdvanceAccount,
);

LotteryCustomerAdvanceAccountSchema.index({ orgId: 1, createdAt: 1 });
// 同一家分店的客戶名稱唯一(已軟刪除的不算)
LotteryCustomerAdvanceAccountSchema.index(
  { orgId: 1, name: 1 },
  { unique: true, partialFilterExpression: { deletedAt: { $type: "null" } } },
);
LotteryCustomerAdvanceAccountSchema.plugin(baseFieldsPlugin);
LotteryCustomerAdvanceAccountSchema.plugin(tenantScopePlugin, {
  moduleData: true,
});
LotteryCustomerAdvanceAccountSchema.path("moduleKey").default(ACCOUNTS_KEY);
