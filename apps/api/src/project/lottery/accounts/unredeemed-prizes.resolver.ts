import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentOperator } from "../../../auth/decorators";
import type { OperatorContext } from "../../../database/operator-context";
import { StorageService } from "../../../storage/storage.service";
import { RequireTenant } from "../../tenant-scope/require-tenant.decorator";
import {
  ClaimLotteryUnredeemedPrizeInput,
  LotteryUnredeemedPrizesInput,
  RecordLotteryUnredeemedPrizeInput,
  ReverseLotteryUnredeemedPrizeInput,
} from "./dto/lottery-unredeemed-prize.input";
import {
  LotteryUnredeemedPrizeAccountModel,
  LotteryUnredeemedPrizeModel,
  LotteryUnredeemedPrizePayload,
  LotteryUnredeemedPrizesPayload,
} from "./models/lottery-unredeemed-prize.model";
import { UnredeemedPrizesService } from "./unredeemed-prizes.service";

/**
 * 銀未兌的 GraphQL 端點(客戶回饋 2026-12 B5–B9;權限表正本 `docs/modules/project/accounts.md`)。
 * 權限由 service 檢查(`view-unredeemed-prizes` / `record-unredeemed-prize` / `reverse-unredeemed-prize`)。
 */
@RequireTenant()
@Resolver(() => LotteryUnredeemedPrizeModel)
export class LotteryUnredeemedPrizesResolver {
  constructor(
    private readonly service: UnredeemedPrizesService,
    private readonly storage: StorageService,
  ) {}

  @Query(() => LotteryUnredeemedPrizesPayload, {
    name: "lotteryUnredeemedPrizes",
  })
  lotteryUnredeemedPrizes(
    @Args("input") input: LotteryUnredeemedPrizesInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizesPayload> {
    return this.service.list(operator, input);
  }

  /** 單筆(詳情彈窗):照片的短效讀取網址在讀得到這筆之後才簽。 */
  @Query(() => LotteryUnredeemedPrizePayload, {
    name: "lotteryUnredeemedPrize",
  })
  async lotteryUnredeemedPrize(
    @Args("id", { type: () => ID }) id: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizePayload> {
    const { item, photoPath } = await this.service.get(operator, id);
    return { item, photoUrl: await this.storage.readUrlOf(photoPath) };
  }

  /** 登記 / [已領獎] 的帳戶選項(那家分店能用的使用中帳戶)。 */
  @Query(() => [LotteryUnredeemedPrizeAccountModel], {
    name: "lotteryUnredeemedPrizeAccounts",
  })
  lotteryUnredeemedPrizeAccounts(
    @Args("orgId", { type: () => ID }) orgId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizeAccountModel[]> {
    return this.service.accountOptions(operator, orgId);
  }

  @Mutation(() => LotteryUnredeemedPrizeModel, {
    name: "recordLotteryUnredeemedPrize",
  })
  recordLotteryUnredeemedPrize(
    @Args("input") input: RecordLotteryUnredeemedPrizeInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizeModel> {
    return this.service.record(operator, input);
  }

  @Mutation(() => LotteryUnredeemedPrizeModel, {
    name: "claimLotteryUnredeemedPrize",
  })
  claimLotteryUnredeemedPrize(
    @Args("input") input: ClaimLotteryUnredeemedPrizeInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizeModel> {
    return this.service.claim(operator, input);
  }

  @Mutation(() => LotteryUnredeemedPrizeModel, {
    name: "reverseLotteryUnredeemedPrize",
  })
  reverseLotteryUnredeemedPrize(
    @Args("input") input: ReverseLotteryUnredeemedPrizeInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryUnredeemedPrizeModel> {
    return this.service.reverse(operator, input);
  }
}
