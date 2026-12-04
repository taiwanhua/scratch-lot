import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentOperator } from "../../../auth/decorators";
import type { OperatorContext } from "../../../database/operator-context";
import { RequirePermission } from "../../../permission/require-permission.decorator";
import { RequireTenant } from "../../tenant-scope/require-tenant.decorator";
import { DEALERS_PERMISSIONS } from "./dealer-keys";
import {
  CreateLotteryFarmAssociationInput,
  DeleteLotteryFarmAssociationInput,
  LotteryFarmAssociationSameNamesInput,
  LotteryFarmAssociationsInput,
  UpdateLotteryFarmAssociationInput,
} from "./dto/lottery-farm-association.input";
import { FarmAssociationsService } from "./farm-associations.service";
import {
  DeleteLotteryFarmAssociationPayload,
  LotteryFarmAssociationModel,
  LotteryFarmAssociationPayload,
  LotteryFarmAssociationSameNamesPayload,
  LotteryFarmAssociationsPayload,
} from "./models/lottery-farm-association.model";

/**
 * 農會的 GraphQL 端點(權限表正本 `docs/modules/project/dealers.md`):讀取看有沒有綁
 * `dealers.farm-associations`(service);寫入守 `dealers.farm-associations.create` / `edit`(刪除也用 `edit`)。
 * 「綁定的甲類」用經銷商清單 `lotteryDealers(input: { type: A, farmAssociationId })`。
 */
@RequireTenant()
@Resolver(() => LotteryFarmAssociationModel)
export class LotteryFarmAssociationsResolver {
  constructor(private readonly service: FarmAssociationsService) {}

  @Query(() => LotteryFarmAssociationsPayload, {
    name: "lotteryFarmAssociations",
  })
  lotteryFarmAssociations(
    @Args("input") input: LotteryFarmAssociationsInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryFarmAssociationsPayload> {
    return this.service.list(operator, input);
  }

  @Query(() => LotteryFarmAssociationPayload, {
    name: "lotteryFarmAssociation",
  })
  async lotteryFarmAssociation(
    @Args("id", { type: () => ID }) id: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryFarmAssociationPayload> {
    return { item: await this.service.findOne(operator, id) };
  }

  @Query(() => LotteryFarmAssociationSameNamesPayload, {
    name: "lotteryFarmAssociationSameNames",
  })
  lotteryFarmAssociationSameNames(
    @Args("input") input: LotteryFarmAssociationSameNamesInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryFarmAssociationSameNamesPayload> {
    return this.service.sameNames(operator, input);
  }

  @RequirePermission(DEALERS_PERMISSIONS.farmAssociationsCreate)
  @Mutation(() => LotteryFarmAssociationPayload)
  async createLotteryFarmAssociation(
    @Args("input") input: CreateLotteryFarmAssociationInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryFarmAssociationPayload> {
    return { item: await this.service.create(operator, input) };
  }

  @RequirePermission(DEALERS_PERMISSIONS.farmAssociationsEdit)
  @Mutation(() => LotteryFarmAssociationPayload)
  async updateLotteryFarmAssociation(
    @Args("input") input: UpdateLotteryFarmAssociationInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryFarmAssociationPayload> {
    return { item: await this.service.update(operator, input) };
  }

  @RequirePermission(DEALERS_PERMISSIONS.farmAssociationsEdit)
  @Mutation(() => DeleteLotteryFarmAssociationPayload)
  async deleteLotteryFarmAssociation(
    @Args("input") input: DeleteLotteryFarmAssociationInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<DeleteLotteryFarmAssociationPayload> {
    return {
      success: true,
      deletedId: await this.service.delete(operator, input.id),
    };
  }
}
