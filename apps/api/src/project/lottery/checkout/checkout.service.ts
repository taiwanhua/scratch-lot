import { Inject, Injectable } from "@nestjs/common";
import { type ClientSession, Types } from "mongoose";

import type { StoredValues } from "@repo/domain/form";
import {
  CHECKOUT_FIELD_KEYS,
  CHECKOUT_REASONS,
  CHECKOUT_STATUS,
  COUNT_MODE,
  type CheckoutDraft,
  type CheckoutStocktakeChoice,
  STOCKTAKE_STATUS,
  STORE_PERMISSIONS,
  checkoutDeclaredProblemsOf,
  checkoutDeclaredTotalsOf,
  checkoutHandoverProblemOf,
  countedTotalOf,
  expectedCashTotalOf,
  isDiffReasonRequired,
  isStocktakeReusable,
  parseCheckoutDraft,
  redemptionTotalProblemOf,
  registeredRedemptionsOf,
  requiresRedemptionTotal,
  withDeclaredCashItems,
} from "@repo/domain/project/lottery";
import {
  CHECKOUT_HANDOVER_REF_TYPE,
  CUSTOMER_ADVANCE_SOURCE,
} from "@repo/domain/project/lottery-accounts";
import { LOTTERY_FIELD_CATEGORY_KEYS } from "@repo/domain/project/lottery-fields";

import {
  FormSubmissionsRepository,
  OrgsRepository,
} from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { RelationService } from "../../../database/relation.service";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { FieldOptionsService } from "../../../fields/field-options.service";
import type { FormGuardResult } from "../../../workflows/workflow-engine/lifecycle/form-lifecycle-registration";
import type {
  CheckoutCashItem,
  CheckoutDeclared,
  LotteryCheckout,
} from "../../database/lottery-checkouts/lottery-checkout.schema";
import { LotteryCheckoutsRepository } from "../../database/lottery-checkouts/lottery-checkouts.repository";
import { LotteryStocktakesRepository } from "../../database/lottery-stocktakes/lottery-stocktakes.repository";
import { LotteryShiftsRepository } from "../../database/lottery-store/lottery-shifts.repository";
import {
  type CustomerAdvanceAccountRecord,
  CustomerAdvanceLedger,
} from "../accounts/customer-advance-ledger";
import { CashLedgerService } from "../cash/cash-ledger.service";
import { LOTTERY_FIELD_CATEGORIES } from "../field-options/lottery-field-options";
import { StoreCountModeService } from "../settings/store-count-mode.service";
import { StocktakeSessions } from "../stocktake/stocktake-sessions";
import type { StocktakeService } from "../stocktake/stocktake.service";
import { STOCKTAKE_SERVICE } from "../stocktake/stocktake.token";
import { type ShiftRecord, parseId } from "../store/shift-views";
import {
  StoreAccess,
  type StoreGrant,
  isStoreManager,
} from "../store/store-access";
import { StoreClock } from "../store/store-clock";
import { StoreFormsQueryService } from "../store/store-forms-query.service";
import { StoreSalesSupport } from "../store/store-sales-support";
import { conflictError, validationError } from "./checkout-error";
import { ExpectedCashItems } from "./expected-cash";

/** 盤點的範圍:分店 + 收銀點(交班);日結是全店(`cashPointId = null`)。 */
export interface StocktakeScope {
  orgId: string;
  cashPointId: string | null;
}

const block = (code: string, message: string): FormGuardResult => ({
  code,
  message,
});

/** 結帳內容(表單的 `draft` 欄位)→ 讀得懂的結帳內容;讀不懂 = null。 */
export function draftOfValues(values: StoredValues): CheckoutDraft | null {
  const parsed = parseCheckoutDraft(values[CHECKOUT_FIELD_KEYS.draft]);
  return parsed.ok ? parsed.draft : null;
}

/**
 * 交班結帳(專案規格 6.9、8.7、6.0;正本 `docs/modules/project/store.md`「交班結帳」)的寫入與守門:
 *
 * - `checkDraft`(`beforeSubmit`,只讀):有 `store.checkout`、是負責人或店長;班開著(退回後修改 = 自己那張);
 *   這一班沒有其他審核中的結帳;盤點方式合法(沿用 30 分鐘內 / 現在盤點照盤點的守門 / 跳過要 `store.skip-stocktake` + 原因);
 *   差額不為 0 要原因;交接(留給下一班 > 0 要接班人、沒有接班人必須是 0、接班人是這家店的人)
 * - `submitFromSubmission`(`submitted`):同一個交易鎖住抽屜、算應有現金各項並快照、建立(或退回後改寫)結帳單、
 *   建立盤點單(現在盤點)、這一班結束(`closedAt`、`checkoutId`)、下一班已先開時更新它的期初
 * - `markReturned`(`returned` / `withdrawn`):結帳單 → 已退回(自己的盤點單也退回)
 * - `apply`(`completed`):套用自己的盤點單、結帳單 → 已確認
 * - **駁回前、作廢前一律擋下**(只能退回)
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly checkouts: LotteryCheckoutsRepository,
    private readonly stocktakes: LotteryStocktakesRepository,
    private readonly shifts: LotteryShiftsRepository,
    private readonly orgs: OrgsRepository,
    private readonly submissions: FormSubmissionsRepository,
    private readonly relations: RelationService,
    private readonly fieldOptions: FieldOptionsService,
    private readonly support: StoreSalesSupport,
    private readonly access: StoreAccess,
    private readonly clock: StoreClock,
    private readonly storeForms: StoreFormsQueryService,
    private readonly expectedCash: ExpectedCashItems,
    @Inject(STOCKTAKE_SERVICE)
    private readonly stocktakeService: StocktakeService,
    private readonly countModes: StoreCountModeService,
    private readonly stocktakeSessions: StocktakeSessions,
    private readonly customerAdvances: CustomerAdvanceLedger,
    private readonly cashLedger: CashLedgerService,
  ) {}

  // ---- 守門 ----

  /** 送出前守門(`beforeSubmit`)。 */
  async checkSubmit(
    operator: OperatorContext,
    submissionId: Types.ObjectId,
    values: StoredValues,
  ): Promise<FormGuardResult> {
    const draft = draftOfValues(values);
    if (draft === null) {
      return block(CHECKOUT_REASONS.invalid, "checkout draft is invalid");
    }
    return this.checkDraft(operator, submissionId, draft);
  }

  async checkDraft(
    operator: OperatorContext,
    submissionId: Types.ObjectId | null,
    draft: CheckoutDraft,
  ): Promise<FormGuardResult> {
    const grant = await this.access.grantOf(operator);
    if (!grant.has(STORE_PERMISSIONS.checkout)) {
      return block(CHECKOUT_REASONS.forbidden, "missing store.checkout");
    }
    const shift = await this.shiftOfDraft(operator, draft);
    if (shift === null) {
      return block(CHECKOUT_REASONS.invalid, "shift does not match the draft");
    }
    if (!this.canCheckout(operator, grant, shift)) {
      return block(
        CHECKOUT_REASONS.forbidden,
        "only the shift owner or a store manager can check out",
      );
    }
    const shiftState = await this.checkShiftState(
      operator,
      shift,
      submissionId,
    );
    if (shiftState !== null) {
      return shiftState;
    }
    // 全店盤點中各台不能交班(張數店規格 8.5a,兩種店相同;使用者定維持)
    const wholeStore = await this.stocktakeSessions.wholeStoreOf(
      operator,
      await this.support.mustStore(operator, String(shift.orgId)),
    );
    if (wholeStore !== null) {
      return block(
        CHECKOUT_REASONS.stocktakeInProgress,
        `whole-store stocktake in progress by ${wholeStore.byName}`,
      );
    }
    const stocktake = await this.checkStocktakeChoice(
      operator,
      grant,
      { orgId: draft.orgId, cashPointId: draft.cashPointId },
      draft.stocktake,
    );
    if (stocktake !== null) {
      return stocktake;
    }
    const recorded = await this.expectedCash.of(operator, shift);
    const redemptionTotal = await this.checkRedemptionTotal(
      operator,
      shift.orgId,
      draft,
      recorded,
    );
    if (redemptionTotal !== null) {
      return redemptionTotal;
    }
    const declared = await this.declaredOf(operator, shift.orgId, draft);
    if (!declared.ok) {
      return block(declared.code, declared.message);
    }
    const counted = countedTotalOf(draft.denominations);
    const expected = expectedCashTotalOf(
      withDeclaredCashItems(recorded, draft),
    );
    if (isDiffReasonRequired(counted - expected)) {
      const reason = await this.reasonOf(
        operator,
        LOTTERY_FIELD_CATEGORY_KEYS.checkoutDiffReason,
        { reasonKey: draft.diffReasonKey, reasonNote: draft.diffReasonNote },
      );
      if (reason === null) {
        return block(
          CHECKOUT_REASONS.reasonRequired,
          "difference reason is required",
        );
      }
    }
    return this.checkHandover(operator, shift, draft, counted);
  }

  /**
   * 兌獎合計(客戶回饋 2026-12):張數店(含轉換中)必填、不能小於這一班已刷條碼登記的兌獎合計;編號店不能填。
   * 已登記取應有現金各項裡的兌獎(班開著時登記、沒撤銷的)。
   */
  private async checkRedemptionTotal(
    reader: OperatorContext,
    orgId: Types.ObjectId,
    draft: CheckoutDraft,
    recorded: readonly CheckoutCashItem[],
  ): Promise<FormGuardResult> {
    const problem = redemptionTotalProblemOf({
      requiresTotal: requiresRedemptionTotal(
        await this.countModes.modeOf(reader, orgId),
      ),
      total: draft.redemptionTotal,
      registered: registeredRedemptionsOf(recorded),
    });
    switch (problem) {
      case null: {
        return null;
      }
      case "below_registered": {
        return block(
          CHECKOUT_REASONS.redemptionTotalBelowRegistered,
          "redemption total is below the registered redemptions",
        );
      }
      case "required": {
        return block(
          CHECKOUT_REASONS.redemptionTotalRequired,
          "redemption total is required for count stores",
        );
      }
      case "not_allowed": {
        return block(
          CHECKOUT_REASONS.invalid,
          "numbered stores do not declare a redemption total",
        );
      }
    }
  }

  /**
   * 第 ③ 步申報(客戶回饋 2026-12):格式(電腦型非負整數、運彩整數可負、代墊款列要帳戶與正整數金額),代墊款列的
   * 帳戶要是這一班分店使用中的(C1)。合格 → 快照(帶送出當下的帳戶名);舊的結帳內容沒有申報 → `declared = null`。
   */
  private async declaredOf(
    reader: OperatorContext,
    orgId: Types.ObjectId,
    draft: CheckoutDraft,
  ): Promise<
    | { ok: true; declared: CheckoutDeclared | null }
    | { ok: false; code: string; message: string; fields: string[] }
  > {
    const value = draft.declared ?? null;
    if (value === null) {
      return { ok: true, declared: null };
    }
    const problems = checkoutDeclaredProblemsOf(value);
    if (problems.length > 0) {
      return {
        ok: false,
        code: CHECKOUT_REASONS.declaredInvalid,
        message: "declared cash is invalid",
        fields: problems,
      };
    }
    const active =
      value.customerAdvances.length === 0
        ? []
        : await this.customerAdvances.activeAccountsOf(reader, orgId);
    const accounts = new Map<string, CustomerAdvanceAccountRecord>(
      active.map((account) => [String(account._id), account]),
    );
    const unusable = value.customerAdvances.flatMap((row, index) =>
      accounts.has(row.accountId)
        ? []
        : [`customerAdvances.${String(index)}.accountId`],
    );
    if (unusable.length > 0) {
      return {
        ok: false,
        code: CHECKOUT_REASONS.customerAdvanceAccountNotUsable,
        message: "customer advance account is not usable here",
        fields: unusable,
      };
    }
    return {
      ok: true,
      declared: {
        computerSales: value.computerSales,
        computerRedemptions: value.computerRedemptions,
        giftTotal: value.giftTotal,
        sportsBalance: value.sportsBalance,
        customerAdvances: value.customerAdvances.map((row) => {
          const account = accounts.get(row.accountId);
          return {
            accountId: account?._id ?? new Types.ObjectId(row.accountId),
            accountName: account?.name ?? "",
            direction: row.direction,
            amount: row.amount,
            note: row.note,
          };
        }),
      },
    };
  }

  /** 送出時的第 ③ 步申報(`declaredOf`);不合格 → `VALIDATION_FAILED`。 */
  private async mustDeclaredOf(
    reader: OperatorContext,
    orgId: Types.ObjectId,
    draft: CheckoutDraft,
  ): Promise<CheckoutDeclared | null> {
    const declared = await this.declaredOf(reader, orgId, draft);
    if (!declared.ok) {
      throw validationError(declared.message, declared.fields, declared.code);
    }
    return declared.declared;
  }

  /** 結帳內容指的那一班(分店、收銀點都要對得上);對不上 = null。 */
  private async shiftOfDraft(
    operator: OperatorContext,
    draft: CheckoutDraft,
  ): Promise<ShiftRecord | null> {
    const shiftId = parseId(draft.shiftId);
    const shift =
      shiftId === null ? null : await this.shifts.findById(operator, shiftId);
    return shift !== null &&
      String(shift.orgId) === draft.orgId &&
      String(shift.cashPointId) === draft.cashPointId
      ? shift
      : null;
  }

  /** 這一班沒有其他審核中的結帳;班開著(退回後再送出 = 自己那張結帳的班)。 */
  private async checkShiftState(
    operator: OperatorContext,
    shift: ShiftRecord,
    submissionId: Types.ObjectId | null,
  ): Promise<FormGuardResult> {
    const pending = await this.checkouts.findOne(operator, {
      shiftId: shift._id,
      status: CHECKOUT_STATUS.pending,
      ...(submissionId === null ? {} : { submissionId: { $ne: submissionId } }),
    });
    if (pending !== null) {
      return block(
        CHECKOUT_REASONS.pendingExists,
        "this shift already has a checkout under review",
      );
    }
    const own = await this.checkouts.findOne(operator, { shiftId: shift._id });
    const isResubmit =
      own !== null &&
      submissionId !== null &&
      own.submissionId.equals(submissionId);
    return shift.closedAt !== null && !isResubmit
      ? block(CHECKOUT_REASONS.shiftClosed, "shift already closed")
      : null;
  }

  /**
   * 交接:留給下一班是非負整數、不超過實點、> 0 要接班人(沒有接班人必須是 0);接班人不是申請人也不是這一班的負責人
   * (接班人 = 下一班的人)、是這家店的人。
   */
  private async checkHandover(
    operator: OperatorContext,
    shift: ShiftRecord,
    draft: CheckoutDraft,
    counted: number,
  ): Promise<FormGuardResult> {
    const handover = checkoutHandoverProblemOf({ ...draft, counted });
    if (handover === "invalid_amount") {
      return block(CHECKOUT_REASONS.invalid, "left for next is invalid");
    }
    if (handover === "exceeds_counted") {
      return block(
        CHECKOUT_REASONS.leftExceedsCounted,
        "left for next exceeds the counted cash",
      );
    }
    if (handover === "must_be_zero") {
      return block(
        CHECKOUT_REASONS.leftMustBeZero,
        "left for next must be 0 without a successor",
      );
    }
    if (draft.successorId === null) {
      return null;
    }
    const successorId = parseId(draft.successorId);
    if (
      successorId !== null &&
      (successorId.equals(shift.openedBy) ||
        (operator.actorId !== null && successorId.equals(operator.actorId)))
    ) {
      return block(
        CHECKOUT_REASONS.successorSelf,
        "successor cannot be the applicant or the shift owner",
      );
    }
    const members =
      successorId === null
        ? []
        : await this.relations.listUserIdsOfOrg(shift.orgId);
    return successorId !== null && members.some((id) => id.equals(successorId))
      ? null
      : block(
          CHECKOUT_REASONS.successorInvalid,
          "successor is not a member of this store",
        );
  }

  /** 負責人或店長(店長 = 持有 `store.edit`,`isStoreManager`)。 */
  canCheckout(
    operator: OperatorContext,
    grant: StoreGrant,
    shift: Pick<ShiftRecord, "openedBy">,
  ): boolean {
    return (
      (operator.actorId !== null && shift.openedBy.equals(operator.actorId)) ||
      isStoreManager(grant)
    );
  }

  /**
   * 這家店的交班 / 日結能不能 [跳過] 盤點:要有 `store.skip-stocktake`,而且是編號店
   * (張數店與轉換中不能跳過,跳過就算不出沒刷的銷售;張數店規格 8.1、13.2)。
   */
  async canSkipStocktake(
    operator: OperatorContext,
    grant: StoreGrant,
    orgId: Types.ObjectId,
  ): Promise<boolean> {
    return (
      grant.has(STORE_PERMISSIONS.skipStocktake) &&
      (await this.countModes.modeOf(operator, orgId)) === COUNT_MODE.numbered
    );
  }

  /**
   * 盤點方式的守門(交班:那個收銀點;日結:全店 `cashPointId = null`):跳過要 `store.skip-stocktake` + 原因;
   * 沿用要 30 分鐘內、範圍對;現在盤點照盤點的守門、範圍要對。
   */
  async checkStocktakeChoice(
    operator: OperatorContext,
    grant: StoreGrant,
    scope: StocktakeScope,
    choice: CheckoutStocktakeChoice,
  ): Promise<FormGuardResult> {
    switch (choice.mode) {
      case "skip": {
        if (!grant.has(STORE_PERMISSIONS.skipStocktake)) {
          return block(
            CHECKOUT_REASONS.forbidden,
            "missing store.skip-stocktake",
          );
        }
        // 張數店與轉換中不能跳過(張數店規格 8.1、13.2;有 store.skip-stocktake 也不行)
        if (
          (await this.countModes.modeOf(
            operator,
            new Types.ObjectId(scope.orgId),
          )) !== COUNT_MODE.numbered
        ) {
          return block(
            CHECKOUT_REASONS.skipNotAllowed,
            "count stores cannot skip the stocktake",
          );
        }
        const reason = await this.reasonOf(
          operator,
          LOTTERY_FIELD_CATEGORY_KEYS.skipStocktakeReason,
          choice,
        );
        return reason === null
          ? block(
              CHECKOUT_REASONS.reasonRequired,
              "skip stocktake reason is required",
            )
          : null;
      }
      case "reuse": {
        const reusable = await this.reusableStocktake(operator, scope, choice);
        return reusable === null
          ? block(
              CHECKOUT_REASONS.stocktakeNotReusable,
              "stocktake cannot be reused",
            )
          : null;
      }
      case "new": {
        if (
          choice.draft.orgId !== scope.orgId ||
          choice.draft.scopeCashPointId !== scope.cashPointId
        ) {
          return block(
            CHECKOUT_REASONS.invalid,
            "stocktake draft must cover this cash point",
          );
        }
        return this.stocktakeService.checkDraft(operator, choice.draft, {
          type: scope.cashPointId === null ? "daily" : "shift",
        });
      }
    }
  }

  /**
   * 沿用的盤點:這家店的、範圍是這個收銀點或全店(日結只能沿用全店的)、待核准或已確認(已退回 / 已駁回不行)、
   * 開始盤的時間在 30 分鐘內。
   */
  private async reusableStocktake(
    reader: OperatorContext,
    draft: StocktakeScope,
    choice: { submissionId: string },
    session?: ClientSession,
  ) {
    const submissionId = parseId(choice.submissionId);
    if (submissionId === null) {
      return null;
    }
    const record = await this.stocktakes.findOne(
      reader,
      {
        submissionId,
        orgId: new Types.ObjectId(draft.orgId),
        status: { $in: [STOCKTAKE_STATUS.pending, STOCKTAKE_STATUS.confirmed] },
      },
      session === undefined ? {} : { session },
    );
    if (
      record === null ||
      (record.scopeCashPointId !== null &&
        String(record.scopeCashPointId) !== draft.cashPointId) ||
      !isStocktakeReusable(record.startedAt, this.clock.now())
    ) {
      return null;
    }
    return record;
  }

  /** 原因檢查(欄位管理;其他要說明);不合 → null。 */
  async reasonOf(
    reader: OperatorContext,
    categoryKey: string,
    input: { reasonKey: string | null; reasonNote: string | null },
  ) {
    try {
      return await this.fieldOptions.assertReason(
        reader,
        categoryKey,
        input,
        LOTTERY_FIELD_CATEGORIES,
      );
    } catch {
      return null;
    }
  }

  /** 駁回前(`beforeReject`)、作廢前(`beforeVoid`):一律擋下。 */
  beforeReject(): FormGuardResult {
    return block(
      CHECKOUT_REASONS.rejectForbidden,
      "checkout confirmations cannot be rejected; return it instead",
    );
  }

  beforeVoid(): FormGuardResult {
    return block(
      CHECKOUT_REASONS.voidForbidden,
      "checkout confirmations cannot be voided",
    );
  }

  // ---- 送出 ----

  /**
   * 送出(`submitted`):讀申請的結帳內容,在同一個交易鎖住抽屜(`drawerVersion` +1,和售出 / 投庫序列化)、
   * 算應有現金各項並快照、建立 / 改寫結帳單、建立盤點單(現在盤點)、這一班結束、更新已先開的下一班的期初。
   * 系統身分以租戶邊界讀寫(掛接點沒有操作者的範圍)。
   */
  async submitFromSubmission(
    session: ClientSession,
    tenantId: Types.ObjectId | null,
    submissionId: Types.ObjectId,
  ): Promise<void> {
    const reader = await tenantBoundaryContext(this.orgs, null, tenantId);
    const submission = await this.submissions.findById(reader, submissionId, {
      session,
    });
    const draft = submission === null ? null : draftOfValues(submission.values);
    if (submission === null || draft === null) {
      throw validationError(
        "checkout draft is invalid",
        ["draft"],
        CHECKOUT_REASONS.invalid,
      );
    }
    const shiftId = parseId(draft.shiftId);
    const existing = await this.checkouts.findOne(
      reader,
      { submissionId },
      { session },
    );
    // 第一次送出:鎖住開著的抽屜並結束這一班;退回後再送出:班已結束,只改寫結帳單
    let shift: ShiftRecord | null = null;
    if (shiftId !== null && existing === null) {
      shift = await this.shifts.findOneAndUpdate(
        reader,
        { _id: shiftId, closedAt: null },
        { $inc: { drawerVersion: 1 } },
        { session },
      );
    } else if (shiftId !== null) {
      shift = await this.shifts.findById(reader, shiftId, { session });
    }
    if (shift === null) {
      throw conflictError(
        `shift ${draft.shiftId} is gone or already closed`,
        CHECKOUT_REASONS.shiftClosed,
      );
    }
    const now = this.clock.now();
    const recorded = await this.expectedCash.of(reader, shift, session);
    const redemptionProblem = await this.checkRedemptionTotal(
      reader,
      shift.orgId,
      draft,
      recorded,
    );
    if (redemptionProblem !== null) {
      throw validationError(
        redemptionProblem.message,
        ["redemptionTotal"],
        redemptionProblem.code,
      );
    }
    const declared = await this.mustDeclaredOf(reader, shift.orgId, draft);
    // 交班時輸入的項(未逐張登記的兌獎、第 ③ 步申報)一起快照
    const items = withDeclaredCashItems(recorded, draft);
    const expected = expectedCashTotalOf(items);
    const counted = countedTotalOf(draft.denominations);
    const difference = counted - expected;
    if (draft.leftForNext > counted) {
      throw validationError(
        "left for next exceeds the counted cash",
        ["leftForNext"],
        CHECKOUT_REASONS.leftExceedsCounted,
      );
    }
    const diffReason = isDiffReasonRequired(difference)
      ? await this.reasonOf(
          reader,
          LOTTERY_FIELD_CATEGORY_KEYS.checkoutDiffReason,
          {
            reasonKey: draft.diffReasonKey,
            reasonNote: draft.diffReasonNote,
          },
        )
      : null;
    if (isDiffReasonRequired(difference) && diffReason === null) {
      throw validationError(
        "difference reason is required",
        ["diffReasonKey"],
        CHECKOUT_REASONS.reasonRequired,
      );
    }
    const pending = await this.storeForms.pendingCashImpacts(reader, shift._id);
    const stocktake = await this.writeStocktake(
      session,
      reader,
      tenantId,
      submission,
      { orgId: draft.orgId, cashPointId: draft.cashPointId },
      draft.stocktake,
      "shift",
    );
    // `orgId` 只在建立時寫(BaseRepository 不讓一般更新改它);退回後再送出改寫其餘欄位
    const content: Omit<
      LotteryCheckout,
      "moduleKey" | "tenantId" | "version" | "orgId"
    > = {
      type: "shift",
      status: CHECKOUT_STATUS.pending,
      cashPointId: shift.cashPointId,
      shiftId: shift._id,
      stocktakeMode: draft.stocktake.mode,
      stocktakeId: stocktake.stocktakeId,
      skipReasonKey: stocktake.skip?.reasonKey ?? null,
      skipReason: stocktake.skip?.reasonLabel ?? null,
      skipReasonNote: stocktake.skip?.reasonNote ?? null,
      expectedItems: items,
      expected,
      redemptionTotal: draft.redemptionTotal ?? null,
      declared,
      denominations: draft.denominations.filter((row) => row.count > 0),
      counted,
      difference,
      diffReasonKey: diffReason?.reasonKey ?? null,
      diffReason: diffReason?.reasonLabel ?? null,
      diffReasonNote: diffReason?.reasonNote ?? null,
      pendingImpacts: pending.map((impact) => ({
        submissionId: impact.submissionId,
        formKey: impact.formKey,
        serialNo: impact.serialNo,
        amount: impact.amount,
      })),
      leftForNext: draft.leftForNext,
      successorId: parseId(draft.successorId),
      submittedBy: submission.createdBy ?? null,
      submittedAt: now,
      // 第一次送出的時間與每一次送出的快照(營運報表依期末那一刻有效的那一次算;重跑不變)
      firstSubmittedAt:
        existing?.firstSubmittedAt ?? existing?.submittedAt ?? now,
      attempts: [
        ...(existing?.attempts ?? []),
        {
          submittedAt: now,
          returnedAt: null,
          difference,
          stocktakeMode: draft.stocktake.mode,
          skipReason: stocktake.skip?.reasonLabel ?? null,
          coveredShiftIds: [],
          declared:
            declared === null
              ? null
              : checkoutDeclaredTotalsOf({
                  ...declared,
                  giftTotal: declared.giftTotal ?? 0,
                }),
        },
      ],
      confirmedAt: null,
      confirmedBy: null,
      returnedAt: null,
      coveredFrom: null,
      coveredTo: null,
      coveredShiftIds: [],
      bankDepositAmount: 0,
      bankAccountId: null,
      bankTransactionId: null,
      bankMovementId: null,
      submissionId,
    };
    let checkoutId: Types.ObjectId;
    if (existing === null) {
      const created = await this.checkouts.create(
        reader,
        { orgId: shift.orgId, ...content, version: 0 },
        { session },
      );
      checkoutId = created._id;
    } else {
      await this.checkouts.findOneAndUpdate(
        reader,
        { _id: existing._id, version: existing.version },
        { $set: content, $inc: { version: 1 } },
        { session },
      );
      checkoutId = existing._id;
    }
    if (shift.closedAt === null) {
      await this.shifts.findOneAndUpdate(
        reader,
        { _id: shift._id, closedAt: null },
        { $set: { closedAt: now, checkoutId } },
        { session },
      );
    }
    // 下一班已先開班(期初來自這一班「留給下一班」)→ 期初跟著更新(規格 8.7)
    await this.shifts.updateMany(
      reader,
      { previousShiftId: shift._id, openingFloatSource: "handover" },
      { $set: { openingFloat: draft.leftForNext } },
      { session },
    );
    await this.writeHandoverDeposit(session, reader, shift, submission, {
      amount: counted - draft.leftForNext,
      occurredAt: now,
    });
    await this.support.publish({ orgId: shift.orgId, tenantId });
  }

  /**
   * **交班投庫**(規格 6.9,使用者 2026-12-06 定案):送出時把「實點 − 留給下一班」記成投庫(抽屜 → 小金庫),
   * 現場交班後把營收裝袋放進小金庫。不檢查抽屜應有(照實點);金額 0 不寫。退回後再送出:這張申請目前有效的那一筆
   * 金額沒變 → 保留;變了 → 沖正再依新金額寫。這一班的應有不算它(`CHECKOUT_HANDOVER_REF_TYPE`)。
   */
  private async writeHandoverDeposit(
    session: ClientSession,
    reader: OperatorContext,
    shift: ShiftRecord,
    submission: { _id: Types.ObjectId; serialNo?: string | null },
    next: { amount: number; occurredAt: Date },
  ): Promise<void> {
    const writer = { ...reader, currentOrgId: shift.orgId };
    const rows = await this.cashLedger.movementsOfRef(
      writer,
      CHECKOUT_HANDOVER_REF_TYPE,
      submission._id,
      session,
    );
    const reversed = new Set(
      rows.flatMap((row) =>
        row.reversalOf === null ? [] : [String(row.reversalOf)],
      ),
    );
    const active = rows.find(
      (row) => row.reversalOf === null && !reversed.has(String(row._id)),
    );
    if (active !== undefined && active.amount === next.amount) {
      return;
    }
    if (active !== undefined) {
      await this.cashLedger.reverseCashMovement(session, active._id, {
        operator: writer,
        note: "交班結帳退回後改金額",
        occurredAt: next.occurredAt,
      });
    }
    if (next.amount <= 0) {
      return;
    }
    await this.cashLedger.recordCashMovement(session, {
      operator: writer,
      orgId: shift.orgId,
      type: "deposit",
      from: "drawer",
      to: "vault",
      amount: next.amount,
      occurredAt: next.occurredAt,
      cashPointId: shift.cashPointId,
      shiftId: shift._id,
      refType: CHECKOUT_HANDOVER_REF_TYPE,
      refId: submission._id,
      note:
        submission.serialNo == null
          ? "交班結帳"
          : `交班結帳 ${submission.serialNo}`,
    });
  }

  /**
   * 退回後再送出改成沿用 / 跳過:這張申請自己上一次建立的盤點單(已退回)不再有申請帶它,軟刪除
   * (盤點單只在送出時存在,P24 沒有「已放棄」狀態)。
   */
  private async discardOwnStocktake(
    session: ClientSession,
    reader: OperatorContext,
    submissionId: Types.ObjectId,
  ): Promise<void> {
    const own = await this.stocktakes.findOne(
      reader,
      { submissionId },
      { session },
    );
    if (own !== null) {
      await this.stocktakes.softDeleteById(reader, own._id, { session });
    }
  }

  /**
   * 盤點方式 → 盤點單 id(現在盤點:同一個交易建立;沿用:那一筆;跳過:null + 原因)。交班與日結共用
   * (日結的範圍是全店、盤點單類型 = 日結)。
   */
  async writeStocktake(
    session: ClientSession,
    reader: OperatorContext,
    tenantId: Types.ObjectId | null,
    submission: { _id: Types.ObjectId; createdBy?: Types.ObjectId | null },
    scope: StocktakeScope,
    choice: CheckoutStocktakeChoice,
    type: "shift" | "daily",
  ): Promise<{
    stocktakeId: Types.ObjectId | null;
    skip: {
      reasonKey: string;
      reasonLabel: string;
      reasonNote: string | null;
    } | null;
  }> {
    switch (choice.mode) {
      case "skip": {
        const reason = await this.reasonOf(
          reader,
          LOTTERY_FIELD_CATEGORY_KEYS.skipStocktakeReason,
          choice,
        );
        if (reason === null) {
          throw validationError(
            "skip stocktake reason is required",
            ["stocktake"],
            CHECKOUT_REASONS.reasonRequired,
          );
        }
        await this.discardOwnStocktake(session, reader, submission._id);
        return { stocktakeId: null, skip: reason };
      }
      case "reuse": {
        const record = await this.reusableStocktake(
          reader,
          scope,
          choice,
          session,
        );
        if (record === null) {
          throw validationError(
            "stocktake cannot be reused",
            ["stocktake"],
            CHECKOUT_REASONS.stocktakeNotReusable,
          );
        }
        await this.discardOwnStocktake(session, reader, submission._id);
        return { stocktakeId: record._id, skip: null };
      }
      case "new": {
        await this.stocktakeService.submitStocktakeDraft(
          session,
          choice.draft,
          {
            type,
            submissionId: submission._id,
            tenantId,
            submittedBy: submission.createdBy ?? null,
          },
        );
        const record = await this.stocktakes.findOne(
          reader,
          { submissionId: submission._id },
          { session },
        );
        return { stocktakeId: record?._id ?? null, skip: null };
      }
    }
  }

  // ---- 退回、完成 ----

  /** 退回 / 撤回:結帳單 → 已退回;自己建立的盤點單一起退回(打開時帶入原內容)。 */
  async markReturned(
    session: ClientSession,
    tenantId: Types.ObjectId | null,
    submissionId: Types.ObjectId,
  ): Promise<void> {
    const reader = await tenantBoundaryContext(this.orgs, null, tenantId);
    const now = this.clock.now();
    // 舊資料沒有送出快照:先補空陣列(陣列篩選要欄位存在)
    await this.checkouts.updateMany(
      reader,
      {
        submissionId,
        status: CHECKOUT_STATUS.pending,
        attempts: { $exists: false },
      },
      { $set: { attempts: [] } },
      { session },
    );
    const record = await this.checkouts.findOneAndUpdate(
      reader,
      { submissionId, status: CHECKOUT_STATUS.pending },
      {
        $set: {
          status: CHECKOUT_STATUS.returned,
          returnedAt: now,
          // 這一次送出的快照記下退回時間(營運報表判斷期末那一刻是否有效)
          "attempts.$[open].returnedAt": now,
        },
        $inc: { version: 1 },
      },
      { session, arrayFilters: [{ "open.returnedAt": null }] },
    );
    if (record?.stocktakeMode === "new") {
      await this.stocktakeService.markStatus(
        session,
        tenantId,
        submissionId,
        "returned",
      );
    }
  }

  /**
   * 核准完成:套用自己建立的盤點單(沿用的那一筆有自己的核准),結帳單 → 已確認;
   * 零用金成為下一班期初(由 `registerHandoverAmount` 的登記讀結帳單,不另存)。
   */
  async apply(
    session: ClientSession,
    tenantId: Types.ObjectId | null,
    submissionId: Types.ObjectId,
    approverId: Types.ObjectId | null,
  ): Promise<void> {
    const reader = await tenantBoundaryContext(this.orgs, null, tenantId);
    const record = await this.checkouts.findOne(
      reader,
      { submissionId, status: CHECKOUT_STATUS.pending },
      { session },
    );
    if (record === null) {
      return;
    }
    if (record.stocktakeMode === "new") {
      await this.stocktakeService.apply(
        session,
        tenantId,
        submissionId,
        approverId,
      );
    }
    await this.checkouts.findOneAndUpdate(
      reader,
      { _id: record._id, version: record.version },
      {
        $set: {
          status: CHECKOUT_STATUS.confirmed,
          confirmedAt: this.clock.now(),
          confirmedBy: await this.confirmerOf(
            reader,
            submissionId,
            approverId,
            session,
          ),
        },
        $inc: { version: 1 },
      },
      { session },
    );
    await this.recordCustomerAdvances(session, reader, record);
    await this.support.publish({ orgId: record.orgId, tenantId });
  }

  /**
   * 核准後才把第 ③ 步的代墊款列記進客戶代墊款帳戶(客戶回饋 2026-12;交易時間 = 送出交班結帳的時間,X6)。
   * 帳戶送出後被停用照記(送出時已檢查過);帳戶被刪除(沒有交易才能刪)的那一列略過。
   */
  private async recordCustomerAdvances(
    session: ClientSession,
    reader: OperatorContext,
    record: LotteryCheckout & { _id: Types.ObjectId },
  ): Promise<void> {
    for (const row of record.declared?.customerAdvances ?? []) {
      const account = await this.customerAdvances.findAccount(
        reader,
        row.accountId,
        session,
      );
      if (account === null) {
        continue;
      }
      await this.customerAdvances.record(session, {
        operator: reader,
        account,
        type: row.direction,
        amount: row.amount,
        source: CUSTOMER_ADVANCE_SOURCE.checkout,
        occurredAt: record.submittedAt,
        cashPointId: record.cashPointId,
        shiftId: record.shiftId,
        checkoutId: record._id,
        note: row.note,
      });
    }
  }

  /**
   * 結帳單的確認人(`confirmedBy`):`approverId` = 事後動作的 `decidedBy`(最後核准的人);
   * 沒有(兩關都跳過)= 申請人。
   */
  async confirmerOf(
    reader: OperatorContext,
    submissionId: Types.ObjectId,
    approverId: Types.ObjectId | null,
    session: ClientSession,
  ): Promise<Types.ObjectId | null> {
    if (approverId !== null) {
      return approverId;
    }
    const submission = await this.submissions.findById(reader, submissionId, {
      session,
    });
    return submission?.createdBy ?? null;
  }

  /** 這一班「留給下一班」(`registerHandoverAmount` 的來源):最近一張結帳單;沒有 = 0。 */
  async handoverAmountOf(
    tenantId: Types.ObjectId | null,
    shiftId: Types.ObjectId,
  ): Promise<number> {
    if (tenantId === null) {
      return 0;
    }
    const reader = await tenantBoundaryContext(this.orgs, null, tenantId);
    const record = await this.checkouts.findOne(
      reader,
      { shiftId },
      { sort: { submittedAt: -1 }, select: "leftForNext" },
    );
    return record?.leftForNext ?? 0;
  }
}
