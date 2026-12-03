import { Args, ID, Mutation, Query, Resolver } from "@nestjs/graphql";

import { CurrentOperator } from "../../../auth/decorators";
import type { OperatorContext } from "../../../database/operator-context";
import { RequireTenant } from "../../tenant-scope/require-tenant.decorator";
import { CustomerAdvancesService } from "./customer-advances.service";
import {
  CreateLotteryCustomerAdvanceAccountInput,
  LotteryCustomerAdvanceAccountsInput,
  LotteryCustomerAdvanceTransactionsInput,
  ReverseLotteryCustomerAdvanceInput,
  UpdateLotteryCustomerAdvanceAccountInput,
} from "./dto/lottery-customer-advance.input";
import {
  DeleteLotteryCustomerAdvanceAccountPayload,
  LotteryCustomerAdvanceAccountModel,
  LotteryCustomerAdvanceAccountOptionModel,
  LotteryCustomerAdvanceAccountPayload,
  LotteryCustomerAdvanceAccountsPayload,
  LotteryCustomerAdvanceTransactionPayload,
  LotteryCustomerAdvanceTransactionsPayload,
} from "./models/lottery-customer-advance.model";

/**
 * 客戶代墊款帳戶的 GraphQL 端點(專案規格 10.5;權限表正本 `docs/modules/project/accounts.md`)。
 * 權限由 service 檢查;交易只新增,帳戶管理只能沖正(C2)。看板的收回 / 支付在店面管理的端點。
 */
@RequireTenant()
@Resolver(() => LotteryCustomerAdvanceAccountModel)
export class LotteryCustomerAdvancesResolver {
  constructor(private readonly service: CustomerAdvancesService) {}

  @Query(() => LotteryCustomerAdvanceAccountsPayload, {
    name: "lotteryCustomerAdvanceAccounts",
  })
  async lotteryCustomerAdvanceAccounts(
    @Args("input") input: LotteryCustomerAdvanceAccountsInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceAccountsPayload> {
    return { items: await this.service.list(operator, input) };
  }

  @Query(() => LotteryCustomerAdvanceAccountPayload, {
    name: "lotteryCustomerAdvanceAccount",
  })
  async lotteryCustomerAdvanceAccount(
    @Args("id", { type: () => ID }) id: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceAccountPayload> {
    return { item: await this.service.get(operator, id) };
  }

  @Query(() => [LotteryCustomerAdvanceAccountOptionModel], {
    name: "lotteryCustomerAdvanceAccountOptions",
  })
  lotteryCustomerAdvanceAccountOptions(
    @Args("orgId", { type: () => ID }) orgId: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceAccountOptionModel[]> {
    return this.service.options(operator, orgId);
  }

  @Query(() => LotteryCustomerAdvanceTransactionsPayload, {
    name: "lotteryCustomerAdvanceTransactions",
  })
  lotteryCustomerAdvanceTransactions(
    @Args("input") input: LotteryCustomerAdvanceTransactionsInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceTransactionsPayload> {
    return this.service.transactionsOf(operator, input);
  }

  @Mutation(() => LotteryCustomerAdvanceAccountPayload)
  async createLotteryCustomerAdvanceAccount(
    @Args("input") input: CreateLotteryCustomerAdvanceAccountInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceAccountPayload> {
    return { item: await this.service.create(operator, input) };
  }

  @Mutation(() => LotteryCustomerAdvanceAccountPayload)
  async updateLotteryCustomerAdvanceAccount(
    @Args("input") input: UpdateLotteryCustomerAdvanceAccountInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceAccountPayload> {
    return { item: await this.service.update(operator, input) };
  }

  @Mutation(() => DeleteLotteryCustomerAdvanceAccountPayload)
  async deleteLotteryCustomerAdvanceAccount(
    @Args("id", { type: () => ID }) id: string,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<DeleteLotteryCustomerAdvanceAccountPayload> {
    return { id: await this.service.delete(operator, id) };
  }

  @Mutation(() => LotteryCustomerAdvanceTransactionPayload)
  async reverseLotteryCustomerAdvance(
    @Args("input") input: ReverseLotteryCustomerAdvanceInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<LotteryCustomerAdvanceTransactionPayload> {
    return { item: await this.service.reverse(operator, input) };
  }
}
