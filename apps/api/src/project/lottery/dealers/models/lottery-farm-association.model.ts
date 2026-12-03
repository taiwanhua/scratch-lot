import {
  Field,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { ShareOrgModel } from "../../../../sharing/share-org.model";
import {
  LotteryDealerUserRef,
  LotteryFarmAssociationStatusEnum,
} from "./lottery-dealer.model";

@ObjectType()
export class LotteryFarmAssociationAbilities {
  /** 持有 `dealers.farm-associations.edit` 且不是共用進來的(已含權限判斷):[編輯]、[刪除]。 */
  @Field(() => Boolean)
  canEdit!: boolean;
}

/** 農會(欄位語意正本 `docs/modules/project/dealers.md`「api 介面」)。 */
@ObjectType("LotteryFarmAssociation")
export class LotteryFarmAssociationModel {
  @Field(() => ID)
  id!: string;

  /** 農會名稱(選填)。 */
  @Field(() => String, { nullable: true })
  name!: string | null;

  @Field(() => String, { nullable: true })
  address!: string | null;

  @Field(() => String, { nullable: true })
  phone!: string | null;

  @Field(() => LotteryFarmAssociationStatusEnum)
  status!: LotteryFarmAssociationStatusEnum;

  @Field(() => String, { nullable: true })
  note!: string | null;

  /** 綁定的甲類:讀者看得到的、還沒刪除的甲類筆數(讀取時算;詳情「綁定的甲類」分頁列同一批)。 */
  @Field(() => Int)
  boundDealerCount!: number;

  @Field(() => LotteryDealerUserRef, { nullable: true })
  createdBy!: LotteryDealerUserRef | null;

  @Field(() => GraphQLISODateTime)
  createdAt!: Date;

  @Field(() => GraphQLISODateTime)
  updatedAt!: Date;

  /** 最後修改者(`updatedBy`;系統資訊區塊)。 */
  @Field(() => LotteryDealerUserRef, { nullable: true })
  updatedBy!: LotteryDealerUserRef | null;

  /** 所屬組織(`orgId` = 建立者當時的組織)的名稱;以租戶的組織樹讀,找不到為 null。 */
  @Field(() => String, { nullable: true })
  ownerOrgName!: string | null;

  /** 共用給(ADR-0014;空 = 不共用)。 */
  @Field(() => [ShareOrgModel])
  shareOrgs!: ShareOrgModel[];

  /** 共用進來的(歸屬組織不在讀者的可見範圍):只能看。 */
  @Field(() => Boolean)
  isShared!: boolean;

  @Field(() => LotteryFarmAssociationAbilities)
  abilities!: LotteryFarmAssociationAbilities;
}

@ObjectType()
export class LotteryFarmAssociationsPayload {
  @Field(() => [LotteryFarmAssociationModel])
  items!: LotteryFarmAssociationModel[];

  @Field(() => Int)
  totalCount!: number;

  @Field(() => Int)
  page!: number;

  @Field(() => Int)
  pageSize!: number;
}

@ObjectType()
export class LotteryFarmAssociationPayload {
  @Field(() => LotteryFarmAssociationModel)
  item!: LotteryFarmAssociationModel;
}

/** 同名的農會(只給提醒用的名稱與電話;可能是操作者看不到的那一筆,那一筆不回電話)。 */
@ObjectType()
export class LotteryFarmAssociationSameName {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;

  @Field(() => String, { nullable: true })
  phone!: string | null;
}

@ObjectType()
export class LotteryFarmAssociationSameNamesPayload {
  @Field(() => [LotteryFarmAssociationSameName])
  items!: LotteryFarmAssociationSameName[];

  @Field(() => Int)
  totalCount!: number;
}

@ObjectType()
export class DeleteLotteryFarmAssociationPayload {
  @Field(() => Boolean)
  success!: boolean;

  @Field(() => ID)
  deletedId!: string;
}
