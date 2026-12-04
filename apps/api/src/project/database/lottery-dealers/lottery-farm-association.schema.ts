import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Schema as MongooseSchema, type Types } from "mongoose";

import { baseFieldsPlugin } from "../../../database/plugins/base-fields.plugin";
import {
  type ShareOrg,
  tenantScopePlugin,
} from "../../../database/plugins/tenant-scope.plugin";
import { DEALERS_MODULE_KEY } from "./lottery-dealer.schema";

export const LOTTERY_FARM_ASSOCIATIONS_COLLECTION = "lottery_farm_associations";

/** 農會狀態:啟用 / 停用(固定選項,不放欄位管理)。停用後甲類不能再新選,已綁的照常。 */
export const FARM_ASSOCIATION_STATUSES = ["active", "inactive"] as const;
export type FarmAssociationStatus = (typeof FARM_ASSOCIATION_STATUSES)[number];

/**
 * 農會(客戶回饋 2026-12;正本 `docs/modules/project/dealers.md`「農會」):甲類經銷商所屬的農會,多個甲類對一個農會,
 * 綁定存在甲類上(`lottery_dealers.farmAssociationId`)。藍本是批售客戶:屬經銷商管理模組(`moduleKey = dealers`)、
 * 可見範圍同經銷商(`orgId` = 建立者當時的組織)、可共用;被任何甲類綁定的不能刪除,只能停用。
 */
@Schema({
  collection: LOTTERY_FARM_ASSOCIATIONS_COLLECTION,
  timestamps: true,
})
export class LotteryFarmAssociation {
  /** 所屬組織:建立者當時的組織(可見範圍,ADR-0005)。 */
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  orgId!: Types.ObjectId;

  /** 農會名稱(30 字內,選填);可以重複,同名只提醒。 */
  @Prop({ type: String, default: null })
  name!: string | null;

  /** 地址(60 字內)。 */
  @Prop({ type: String, default: null })
  address!: string | null;

  /** 電話(15 字內,只能數字)。 */
  @Prop({ type: String, default: null })
  phone!: string | null;

  /** 狀態(預設啟用)。 */
  @Prop({ type: String, enum: FARM_ASSOCIATION_STATUSES, default: "active" })
  status!: FarmAssociationStatus;

  /** 備註(1000 字內)。 */
  @Prop({ type: String, default: null })
  note!: string | null;

  /** 模組 key(plugin 宣告;本表固定 `dealers`)。 */
  moduleKey!: string;

  /** 租戶頂層 id(plugin 宣告)。 */
  tenantId!: Types.ObjectId | null;

  /** 共用給(plugin 宣告的共用清單;預設不共用,有 `dealers.farm-associations.edit` 的人設定)。 */
  shareOrgs!: ShareOrg[];
}

export const LotteryFarmAssociationSchema = SchemaFactory.createForClass(
  LotteryFarmAssociation,
);

LotteryFarmAssociationSchema.index({ orgId: 1, createdAt: 1 });
// 同名提醒以整個租戶查名稱(名稱可以重複,不是唯一索引)
LotteryFarmAssociationSchema.index({ tenantId: 1, name: 1 });
LotteryFarmAssociationSchema.plugin(baseFieldsPlugin);
// 可共用、預設不共用、可編輯(ADR-0014);名稱類欄位可經租戶內引用名稱出口讀(看得到甲類就看得到它綁的農會名稱)
LotteryFarmAssociationSchema.plugin(tenantScopePlugin, {
  moduleData: true,
  sharing: {
    mode: "shareable",
    defaultShareOrgs: "none",
    editable: true,
  },
  refFields: ["name", "phone", "status"],
});
LotteryFarmAssociationSchema.path("moduleKey").default(DEALERS_MODULE_KEY);
