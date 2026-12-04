import { Field, ID, InputType, Int } from "@nestjs/graphql";

import { ShareOrgInput } from "../../../../sharing/share-org.model";
import { LotteryFarmAssociationStatusEnum } from "../models/lottery-dealer.model";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./lottery-dealer.input";

/** 農會清單:篩選狀態、關鍵字(名稱、地址、電話)。 */
@InputType()
export class LotteryFarmAssociationsInput {
  @Field(() => String, { nullable: true })
  keyword?: string | null;

  @Field(() => LotteryFarmAssociationStatusEnum, { nullable: true })
  status?: LotteryFarmAssociationStatusEnum | null;

  @Field(() => Int, { nullable: true, defaultValue: 1 })
  page?: number;

  @Field(() => Int, {
    nullable: true,
    defaultValue: DEFAULT_PAGE_SIZE,
    description: `每頁筆數,上限 ${String(MAX_PAGE_SIZE)}`,
  })
  pageSize?: number;
}

/** 同名提醒:租戶內名稱相同(前後空白去掉後完全相同)、還沒刪除的農會;`excludeId` = 正在編輯的那一筆。 */
@InputType()
export class LotteryFarmAssociationSameNamesInput {
  @Field(() => String)
  name!: string;

  @Field(() => ID, { nullable: true })
  excludeId?: string | null;
}

@InputType({ isAbstract: true })
abstract class LotteryFarmAssociationFieldsInput {
  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => String, { nullable: true })
  address?: string | null;

  @Field(() => String, { nullable: true })
  phone?: string | null;

  @Field(() => LotteryFarmAssociationStatusEnum, { nullable: true })
  status?: LotteryFarmAssociationStatusEnum | null;

  @Field(() => String, { nullable: true })
  note?: string | null;

  /**
   * 共用給(資料共用,ADR-0014):整份清單;要有 `dealers.farm-associations.edit`(沒有 → `FORBIDDEN`)。
   * 組織要在同一個租戶(可以是自己看不到的),否則 `VALIDATION_FAILED`(fields: ["shareOrgs"])。
   * 新增:缺席 / `null` = 不共用;編輯:缺席 = 不動、`[]` = 不共用、`null` → `VALIDATION_FAILED`。
   */
  @Field(() => [ShareOrgInput], { nullable: true })
  shareOrgs?: ShareOrgInput[] | null;
}

/** 新增農會(需 `dealers.farm-associations.create`):全部選填,狀態預設啟用。 */
@InputType()
export class CreateLotteryFarmAssociationInput extends LotteryFarmAssociationFieldsInput {}

/** 編輯農會(需 `dealers.farm-associations.edit`):缺席 = 不動、`null` = 清空;狀態送 `null` 視同缺席。 */
@InputType()
export class UpdateLotteryFarmAssociationInput extends LotteryFarmAssociationFieldsInput {
  @Field(() => ID)
  id!: string;
}

/** 刪除農會(需 `dealers.farm-associations.edit`):被任何甲類綁定的不能刪除,只能停用。 */
@InputType()
export class DeleteLotteryFarmAssociationInput {
  @Field(() => ID)
  id!: string;
}
