import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import { tenantScopePlugin } from "../../../database/plugins/tenant-scope.plugin";
import { DEALERS_MODULE_KEY } from "./lottery-dealer.schema";

export const LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION =
  "lottery_farm_association_locks";

/**
 * 農會的守門文件(一個農會一筆,歸屬組織同農會;比照 `lottery_wholesale_customer_locks`):「甲類綁定這個農會」與
 * 「刪除農會」在交易裡都對它 `$inc version`(版本號),兩個交易互相衝突、由 `TransactionService` 重跑,重跑的一方
 * 看得到對方(刪除看得到綁定、綁定看到農會已刪除)。不寫在農會上:綁定不算修改農會(修改者、修改時間不動)。
 */
@Schema({
  collection: LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION,
  timestamps: true,
})
export class LotteryFarmAssociationLock {
  /** 歸屬組織(同農會)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  orgId!: Types.ObjectId;

  /** 農會。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  farmAssociationId!: Types.ObjectId;

  /** 每次綁定 / 刪除加 1(只用來製造寫入衝突)。 */
  @Prop({ type: Number, default: 0 })
  version!: number;

  /** 模組 key(plugin 宣告;本表固定 `dealers`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;
}

export const LotteryFarmAssociationLockSchema = SchemaFactory.createForClass(
  LotteryFarmAssociationLock,
);

LotteryFarmAssociationLockSchema.index(
  { farmAssociationId: 1 },
  { unique: true },
);
LotteryFarmAssociationLockSchema.plugin(baseFieldsPlugin);
LotteryFarmAssociationLockSchema.plugin(tenantScopePlugin, {
  moduleData: true,
  sharing: { mode: "private" },
});
LotteryFarmAssociationLockSchema.path("moduleKey").default(DEALERS_MODULE_KEY);
