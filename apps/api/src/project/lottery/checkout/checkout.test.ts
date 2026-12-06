import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { getModelToken } from "@nestjs/mongoose";
import { type Connection, type Model, Types } from "mongoose";

import {
  CHECKOUT_CONFIRM_FORM_KEY,
  CHECKOUT_FIELD_KEYS,
  CHECKOUT_REASONS,
  type CheckoutDraft,
  STORE_PERMISSIONS as S,
  type StocktakeDraft,
  serializeCheckoutDraft,
} from "@repo/domain/project/lottery";
import { CHECKOUT_HANDOVER_REF_TYPE } from "@repo/domain/project/lottery-accounts";
import { LOTTERY_FIELD_CATEGORY_KEYS } from "@repo/domain/project/lottery-fields";
import type { StepDef } from "@repo/domain/workflow";

import {
  type AuthTestApp,
  type GraphqlResult,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg } from "../../../auth/test-support/fixtures";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import {
  ASSIGN,
  CREATE_FORM,
  definitionOf,
  field,
  ok as formOk,
  publishDefinition,
  rootToken,
} from "../../../forms/test-support/form-fixtures";
import { createRole } from "../../../permission/test-support/fixtures";
import {
  DECIDE,
  type Person,
  SUBMIT_SUBMISSION,
  VOID,
  WORKFLOW_TEST_TIMEOUT_MS,
  type World,
  bindForm,
  decideOn,
  pendingTaskOf,
  person,
  publishWorkflow,
  reviewStep,
  roleSource,
} from "../../../workflows/test-support/workflow-fixtures";
import { LOTTERY_CASH_MOVEMENTS_COLLECTION } from "../../database/lottery-accounts/lottery-cash-movement.schema";
import { LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION } from "../../database/lottery-accounts/lottery-customer-advance-account.schema";
import { LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION } from "../../database/lottery-accounts/lottery-customer-advance-transaction.schema";
import { LOTTERY_CASH_POINTS_COLLECTION } from "../../database/lottery-cash-points/lottery-cash-point.schema";
import {
  LOTTERY_CHECKOUTS_COLLECTION,
  LotteryCheckout,
} from "../../database/lottery-checkouts/lottery-checkout.schema";
import { LOTTERY_TICKETS_COLLECTION } from "../../database/lottery-inventory/lottery-ticket.schema";
import { LOTTERY_STORE_COUNT_MODES_COLLECTION } from "../../database/lottery-settings/lottery-store-count-mode.schema";
import { LOTTERY_STOCKTAKES_COLLECTION } from "../../database/lottery-stocktakes/lottery-stocktake.schema";
import { LOTTERY_SHIFTS_COLLECTION } from "../../database/lottery-store/lottery-shift.schema";
import { useFakeNow } from "../../test-support/test-clock";
import { drawerCashSourceNames } from "../store/drawer-cash";
import { StoreClock } from "../store/store-clock";
import { seedReasonCategory } from "../test-support/master-data-fixtures";
import { EXPECTED_CASH_SOURCE_NAMES } from "./expected-cash";

jest.setTimeout(WORKFLOW_TEST_TIMEOUT_MS);

const byName = (a: string, b: string) => a.localeCompare(b, "zh-Hant");

// ---- GraphQL ----

const WIZARD = /* GraphQL */ `
  query Wizard($shiftId: ID!) {
    lotteryCheckoutWizard(shiftId: $shiftId) {
      shift {
        id
        cashPoint {
          name
        }
        openedBy {
          name
        }
        closed
      }
      canSubmit
      canSkipStocktake
      requiresRedemptionTotal
      reusableStocktake {
        submissionId
        scopeName
      }
      redemptions {
        ticketLabel
        prizeAmount
      }
      redemptionTotal
      expectedItems {
        kind
        count
        amount
        entries {
          refType
          label
          amount
        }
      }
      expected
      pendingImpacts {
        formKey
        amount
      }
      successorOptions {
        id
        name
      }
    }
  }
`;

const BOARD = /* GraphQL */ `
  query Board($orgId: ID!) {
    lotteryStoreBoard(orgId: $orgId) {
      item {
        cashPoints {
          id
          shift {
            id
            expectedCash
          }
        }
      }
    }
  }
`;

const SUBMIT = /* GraphQL */ `
  mutation Submit($input: CreateAndSubmitFormSubmissionInput!) {
    createAndSubmitFormSubmission(input: $input) {
      submission {
        id
        status
        editVersion
      }
    }
  }
`;

const OPEN = /* GraphQL */ `
  mutation Open($input: OpenLotteryShiftInput!) {
    openLotteryShift(input: $input) {
      item {
        id
        openingFloat
      }
    }
  }
`;

const OPEN_FORM = /* GraphQL */ `
  query OpenForm($cashPointId: ID!) {
    lotteryStoreOpenShiftForm(cashPointId: $cashPointId) {
      item {
        plan
        handoverAmount
      }
    }
  }
`;

const SELL = /* GraphQL */ `
  mutation Sell($input: SellLotteryTicketsInput!) {
    sellLotteryTickets(input: $input) {
      items {
        ticketId
      }
    }
  }
`;

const LIST = /* GraphQL */ `
  query List($input: LotteryCheckoutsInput!) {
    lotteryCheckouts(input: $input) {
      total
      items {
        submissionId
        serialNo
        type
        status
        submissionStatus
        cashPoint {
          name
        }
        submittedBy {
          name
        }
        expected
        counted
        difference
      }
    }
  }
`;

const DETAIL = /* GraphQL */ `
  query Detail($submissionId: ID!) {
    lotteryCheckout(submissionId: $submissionId) {
      status
      cashPointPrinterId
      shiftOpenedAt
      shiftClosedAt
      stocktakeMode
      stocktake {
        submissionId
      }
      skipReason
      expected
      counted
      difference
      diffReason
      leftForNext
      successor {
        name
      }
      submittedBy {
        name
      }
      draft
    }
  }
`;

/** 檢視頁的第 ③ 步申報(結帳確認申請檢視頁 ST-28a;E2E 劇本 2 在這裡讀不到結帳單)。 */
const DECLARED_DETAIL = /* GraphQL */ `
  query DeclaredDetail($submissionId: ID!) {
    lotteryCheckout(submissionId: $submissionId) {
      expected
      declared {
        computerSales
        computerRedemptions
        giftTotal
        sportsBalance
        customerAdvances {
          accountId
          accountName
          direction
          amount
          note
        }
      }
    }
  }
`;

interface DeclaredDetailData {
  lotteryCheckout: {
    expected: number;
    declared: {
      computerSales: number;
      computerRedemptions: number;
      sportsBalance: number;
      customerAdvances: {
        accountId: string;
        accountName: string;
        direction: string;
        amount: number;
        note: string | null;
      }[];
    } | null;
  };
}

interface WizardData {
  lotteryCheckoutWizard: {
    shift: {
      id: string;
      cashPoint: { name: string };
      openedBy: { name: string };
      closed: boolean;
    };
    canSubmit: boolean;
    canSkipStocktake: boolean;
    requiresRedemptionTotal: boolean;
    reusableStocktake: {
      submissionId: string;
      scopeName: string | null;
    } | null;
    redemptions: { ticketLabel: string; prizeAmount: number }[];
    redemptionTotal: number;
    expectedItems: {
      kind: string;
      count: number;
      amount: number;
      entries: { refType: string; label: string; amount: number }[];
    }[];
    expected: number;
    pendingImpacts: { formKey: string; amount: number }[];
    successorOptions: { id: string; name: string }[];
  };
}

interface InstanceDoc {
  submissionId: Types.ObjectId;
  steps: { stepKey: string; status: string }[];
}

const base = () => {
  const now = new Date();
  return {
    createdAt: now,
    updatedAt: now,
    createdBy: null,
    updatedBy: null,
    deletedAt: null,
  };
};

const taipei = (time: string) => new Date(`2026-11-05T${time}:00+08:00`);

function now(time: string): void {
  jest.spyOn(StoreClock.prototype, "now").mockReturnValue(taipei(time));
}

/** 實點 = 面額 × 張數;給一個總額自動拆成 1,000 / 100 / 10 / 1。 */
function denominationsOf(total: number): CheckoutDraft["denominations"] {
  let rest = total;
  return [1000, 100, 10, 1].map((value) => {
    const count = Math.floor(rest / value);
    rest -= count * value;
    return { value, count };
  });
}

/**
 * 交班結帳與結帳確認申請(規格 6.9、8.7、6.6、6.0;票面 P26 的驗收條件):打真的 GraphQL 端點、
 * 真的表單引擎 + 兩關流程(接班人 / 店長,照開通腳本的定義)+ 掛接點,對真 MongoDB(TEST-07);
 * 「現在」由 `StoreClock` 注入。每張 200 元。
 *
 * 組織樹:root ─ 租戶甲 ─ 信義店(店內櫃台、店外攤位)
 */
/** 交班第 ③ 步申報(ST-18-2 驗算例的電腦型、運彩)。 */
const declaredOf = (
  advances: NonNullable<CheckoutDraft["declared"]>["customerAdvances"],
) => ({
  computerSales: 8000,
  computerRedemptions: 1500,
  giftTotal: 0,
  sportsBalance: 10_000,
  customerAdvances: advances,
});

describe("交班結帳(GraphQL 端點 + 真 MongoDB)", () => {
  // 前置資料、api 的 `new Date()` 與店面時鐘同一條時間軸:起點早於測試撥到的每個時間
  useFakeNow(new Date("2026-11-05T00:00:00+08:00"));

  let api: AuthTestApp;
  let connection: Connection;
  let world: World;
  let tenant: Types.ObjectId;
  let xinyi: Types.ObjectId;
  let counter: Types.ObjectId;
  let stall: Types.ObjectId;
  let gameId: Types.ObjectId;

  /** 王小明:店員(負責人) */
  let clerkA: Person;
  /** 李小華:店員(接班人) */
  let clerkB: Person;
  /** 店長(`store.edit`,角色「店長」) */
  let manager: Person;
  /** 只有看板 */
  let viewer: Person;
  /** 租戶頂層的人(不是信義店的成員) */
  let outsider: Person;

  let bookSequence = 80_000;
  let requestSequence = 0;

  const gql = (
    who: Person,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<GraphqlResult> =>
    api.graphql(query, variables, { accessToken: who.token });

  async function ok<T>(
    who: Person,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const result = await gql(who, query, variables);
    expect(result.errors).toBeUndefined();
    return result.data as T;
  }

  async function errorOf(
    who: Person,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<Record<string, unknown> | undefined> {
    const result = await gql(who, query, variables);
    return result.errors?.[0]?.extensions;
  }

  async function openShift(
    cashPointId: Types.ObjectId,
    openedBy: Types.ObjectId,
    openingFloat: number,
    overrides: Record<string, unknown> = {},
  ): Promise<Types.ObjectId> {
    const { insertedId } = await connection
      .collection(LOTTERY_SHIFTS_COLLECTION)
      .insertOne({
        orgId: xinyi,
        tenantId: tenant,
        cashPointId,
        openedBy,
        openedAt: taipei("08:00"),
        openingFloat,
        openingFloatSource: "handover",
        previousShiftId: null,
        openingMovementId: null,
        scheduleEntryId: null,
        scheduleTaskSnapshot: null,
        positionMismatch: null,
        closedAt: null,
        checkoutId: null,
        drawerVersion: 0,
        label: "",
        moduleKey: "store",
        ...base(),
        ...overrides,
      });
    return insertedId;
  }

  async function movement(
    shiftId: Types.ObjectId,
    cashPointId: Types.ObjectId,
    type: string,
    from: string,
    to: string,
    amount: number,
    extra: Record<string, unknown> = {},
  ): Promise<Types.ObjectId> {
    const { insertedId } = await connection
      .collection("lottery_cash_movements")
      .insertOne({
        orgId: xinyi,
        tenantId: tenant,
        occurredAt: taipei("10:00"),
        type,
        from,
        to,
        reason: type === "withdraw" ? "change" : null,
        cashPointId,
        shiftId,
        attributedShiftId: null,
        postCloseOf: null,
        amount,
        refType: null,
        refId: null,
        refRevision: null,
        settlementSide: null,
        payee: null,
        note: null,
        reversalOf: null,
        bankTransactionId: null,
        moduleKey: "accounts",
        ...base(),
        ...extra,
      });
    return insertedId;
  }

  async function redemption(
    shiftId: Types.ObjectId,
    cashPointId: Types.ObjectId,
    ticketNo: string,
    prizeAmount: number,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await connection.collection("lottery_redemptions").insertOne({
      orgId: xinyi,
      tenantId: tenant,
      shiftId,
      cashPointId,
      redeemedAt: taipei("09:15"),
      redeemedBy: clerkA.userId,
      gameCode: "5164",
      bookNo: "0056527",
      ticketNo,
      ticketLabel: `5164-056527-${ticketNo}`,
      rawInput: `5164-1-056527-${ticketNo}-0-6`,
      ticketId: null,
      gameId,
      prizeAmount,
      status: "in_store",
      purchaseSubmissionId: null,
      sentAt: null,
      revokedAt: null,
      revokedBy: null,
      revokeReasonKey: null,
      revokeReason: null,
      revokeNote: null,
      replacesId: null,
      postCloseOf: null,
      revokePostCloseOf: null,
      note: null,
      version: 0,
      moduleKey: "store",
      ...base(),
      ...extra,
    });
  }

  /** 一本 20 張拆在 `cashPointId` 檯面(未售)。 */
  async function counterBook(cashPointId: Types.ObjectId) {
    bookSequence += 1;
    const bookNo = String(bookSequence).padStart(7, "0");
    const { insertedId: bookId } = await connection
      .collection("lottery_books")
      .insertOne({
        orgId: xinyi,
        tenantId: tenant,
        gameId,
        gameCode: "5164",
        bookNo,
        bookKey: `5164-${bookNo}`,
        printVersion: "1",
        holderOrgIds: [xinyi],
        purchaseSubmissionId: null,
        purchasedAt: null,
        purchaseDealerId: null,
        rate: 92,
        cost: 3680,
        standardTickets: 20,
        firstTicketNo: "001",
        lastTicketNo: "020",
        skippedTicketNos: [],
        lockedTicketCount: 0,
        status: "normal",
        shareOrgs: [],
        moduleKey: "inventory",
        ...base(),
      });
    await connection.collection(LOTTERY_TICKETS_COLLECTION).insertMany(
      Array.from({ length: 20 }, (_, index) => {
        const ticketNo = String(index + 1).padStart(3, "0");
        return {
          orgId: xinyi,
          tenantId: tenant,
          bookId,
          gameId,
          bookNo,
          ticketNo,
          ticketKey: `5164-${bookNo}-${ticketNo}`,
          status: "unsold",
          location: { kind: "counter", cashPointId },
          lockedBy: null,
          responsibleOrgId: null,
          unitCost: 184,
          soldAt: null,
          soldBy: null,
          soldSource: null,
          version: 1,
          moduleKey: "inventory",
          ...base(),
        };
      }),
    );
    return { bookId, bookNo };
  }

  async function sell(
    who: Person,
    cashPointId: Types.ObjectId,
    bookId: Types.ObjectId,
    ticketNos: readonly string[],
  ): Promise<void> {
    const tickets = await connection
      .collection<{ _id: Types.ObjectId; version: number; ticketNo: string }>(
        LOTTERY_TICKETS_COLLECTION,
      )
      .find({ bookId, ticketNo: { $in: [...ticketNos] } })
      .toArray();
    await ok(who, SELL, {
      input: {
        orgId: String(xinyi),
        localCashPointId: String(cashPointId),
        tickets: tickets.map((ticket) => ({
          ticketId: String(ticket._id),
          version: ticket.version,
        })),
        source: "scan",
      },
    });
  }

  function stocktakeDraftOf(
    cashPointId: Types.ObjectId,
    lines: StocktakeDraft["lines"] = [],
  ): StocktakeDraft {
    return {
      version: 1,
      orgId: String(xinyi),
      scopeCashPointId: String(cashPointId),
      startedAt: taipei("21:30").toISOString(),
      lines,
      unopened: [],
      lostReview: [],
    };
  }

  function draftOf(
    shiftId: Types.ObjectId,
    cashPointId: Types.ObjectId,
    counted: number,
    extra: Partial<CheckoutDraft> = {},
  ): CheckoutDraft {
    return {
      version: 1,
      type: "shift",
      orgId: String(xinyi),
      shiftId: String(shiftId),
      cashPointId: String(cashPointId),
      stocktake: { mode: "new", draft: stocktakeDraftOf(cashPointId) },
      denominations: denominationsOf(counted),
      diffReasonKey: null,
      diffReasonNote: null,
      leftForNext: 0,
      successorId: null,
      ...extra,
    };
  }

  function valuesOf(draft: CheckoutDraft, successorName = "李小華") {
    return {
      [CHECKOUT_FIELD_KEYS.branch]: String(xinyi),
      [CHECKOUT_FIELD_KEYS.type]: "shift",
      [CHECKOUT_FIELD_KEYS.cashPoint]: "店內櫃台",
      [CHECKOUT_FIELD_KEYS.successor]:
        draft.successorId === null
          ? null
          : { id: draft.successorId, label: successorName },
      [CHECKOUT_FIELD_KEYS.leftForNext]: draft.leftForNext,
      [CHECKOUT_FIELD_KEYS.draft]: serializeCheckoutDraft(draft),
    };
  }

  function submit(who: Person, draft: CheckoutDraft): Promise<GraphqlResult> {
    requestSequence += 1;
    return gql(who, SUBMIT, {
      input: {
        formKey: CHECKOUT_CONFIRM_FORM_KEY,
        clientRequestId: `checkout-${String(requestSequence)}`,
        values: valuesOf(draft),
      },
    });
  }

  async function submitOk(who: Person, draft: CheckoutDraft) {
    const result = await submit(who, draft);
    expect(result.errors).toBeUndefined();
    const data = result.data as {
      createAndSubmitFormSubmission: {
        submission: { id: string; status: string; editVersion: number };
      };
    };
    return data.createAndSubmitFormSubmission.submission;
  }

  async function submitBlocked(who: Person, draft: CheckoutDraft) {
    const result = await submit(who, draft);
    return result.errors?.[0]?.extensions;
  }

  async function wizard(who: Person, shiftId: Types.ObjectId) {
    const data = await ok<WizardData>(who, WIZARD, {
      shiftId: String(shiftId),
    });
    return data.lotteryCheckoutWizard;
  }

  async function editVersionOf(submissionId: string): Promise<number> {
    const raw = await connection
      .collection<{ editVersion: number }>("form_submissions")
      .findOne({ _id: new Types.ObjectId(submissionId) });
    return raw?.editVersion ?? 0;
  }

  function checkoutOf(submissionId: string) {
    return connection
      .collection<LotteryCheckout>(LOTTERY_CHECKOUTS_COLLECTION)
      .findOne({ submissionId: new Types.ObjectId(submissionId) });
  }

  function shiftOf(id: Types.ObjectId) {
    return connection
      .collection<{
        openedAt: Date;
        closedAt: Date | null;
        checkoutId: Types.ObjectId | null;
        openingFloat: number;
      }>(LOTTERY_SHIFTS_COLLECTION)
      .findOne({ _id: id });
  }

  async function stepsOf(submissionId: string) {
    const instance = await connection
      .collection<InstanceDoc>("workflow_instances")
      .find({ submissionId: new Types.ObjectId(submissionId) })
      .sort({ _id: -1 })
      .limit(1)
      .next();
    return Object.fromEntries(
      (instance?.steps ?? []).map((step) => [step.stepKey, step.status]),
    );
  }

  async function expectedOfBoard(shiftId: Types.ObjectId): Promise<number> {
    const data = await ok<{
      lotteryStoreBoard: {
        item: {
          cashPoints: { shift: { id: string; expectedCash: number } | null }[];
        };
      };
    }>(clerkA, BOARD, { orgId: String(xinyi) });
    return (
      data.lotteryStoreBoard.item.cashPoints.find(
        (point) => point.shift?.id === String(shiftId),
      )?.shift?.expectedCash ?? -1
    );
  }

  beforeAll(async () => {
    api = await startAuthTestApp("scratch-lot-test-checkout");
    connection = api.connection;
    await api.app
      .get<Model<LotteryCheckout>>(getModelToken(LotteryCheckout.name))
      .init();
    const { insertedId: storeModuleId } = await connection
      .collection("modules")
      .insertOne({
        key: "store",
        name: "店面管理",
        parentId: null,
        ancestors: [],
        route: "store",
        sidebarType: "link",
        order: 10,
        enabled: true,
        isSystem: false,
        icon: null,
        settings: {},
        engine: "form",
        ...base(),
      });
    await connection.collection("permissions").insertMany(
      Object.values(S).map((key) => ({
        key,
        moduleId: storeModuleId,
        name: key,
        enabled: true,
        isSystem: false,
        settings: {},
        source: "seed",
        retiredAt: null,
        ...base(),
      })),
    );
    await seedReasonCategory(
      connection,
      LOTTERY_FIELD_CATEGORY_KEYS.checkoutDiffReason,
      [
        { value: "wrong-change", label: "找錯錢" },
        { value: "other", label: "其他" },
      ],
    );
    await seedReasonCategory(
      connection,
      LOTTERY_FIELD_CATEGORY_KEYS.skipStocktakeReason,
      [
        { value: "short-staffed", label: "人力不足" },
        { value: "other", label: "其他" },
      ],
    );
    tenant = await createOrg(connection, {
      name: "租戶甲",
      settings: { visibility: "subtree" },
    });
    xinyi = await createOrg(connection, { name: "信義店", parentId: tenant });
    const points = connection.collection(LOTTERY_CASH_POINTS_COLLECTION);
    ({ insertedId: counter } = await points.insertOne({
      orgId: xinyi,
      tenantId: tenant,
      positionKey: "position-1",
      name: "店內櫃台",
      order: 1,
      enabled: true,
      printerId: null,
      note: null,
      moduleKey: "master-data",
      ...base(),
    }));
    ({ insertedId: stall } = await points.insertOne({
      orgId: xinyi,
      tenantId: tenant,
      positionKey: "position-2",
      name: "店外攤位",
      order: 2,
      enabled: true,
      printerId: null,
      note: null,
      moduleKey: "master-data",
      ...base(),
    }));
    ({ insertedId: gameId } = await connection
      .collection("lottery_games")
      .insertOne({
        gameCode: "5164",
        name: "發大財",
        status: "on_sale",
        unitPrice: 200,
        ticketsPerBook: 20,
        bookPrice: 4000,
        defaultRate: 92,
        color: null,
        orgId: tenant,
        tenantId: tenant,
        shareOrgs: [{ orgId: tenant, includeDescendants: true }],
        moduleKey: "master-data",
        ...base(),
      }));

    const root = await rootToken(api);
    const admin = await person(api, connection, tenant, tenant, {
      moduleKeys: ["system", "system.workflows", "system.forms"],
      permissionKeys: ["system.workflows.*", "system.forms.*"],
    });
    const clerkScope = {
      moduleKeys: ["store", "apply-center", "apply-center.view-page"],
      permissionKeys: [
        S.view,
        S.create,
        S.sell,
        S.stocktake,
        S.checkout,
        S.openShift,
        "apply-center.view",
      ],
    };
    clerkA = await person(api, connection, xinyi, tenant, clerkScope);
    clerkB = await person(api, connection, xinyi, tenant, clerkScope);
    manager = await person(api, connection, xinyi, tenant, {
      ...clerkScope,
      permissionKeys: [...clerkScope.permissionKeys, S.edit, S.skipStocktake],
    });
    viewer = await person(api, connection, xinyi, tenant, {
      moduleKeys: ["store"],
      permissionKeys: [S.view],
    });
    outsider = await person(api, connection, tenant, tenant, {
      moduleKeys: ["store"],
      permissionKeys: [S.view],
    });
    const managerRole = await createRole(api.app, connection, {
      name: "店長",
      ownerOrgId: tenant,
      assignTo: [manager.userId],
    });
    await connection
      .collection("users")
      .updateOne({ _id: clerkA.userId }, { $set: { name: "王小明" } });
    await connection
      .collection("users")
      .updateOne({ _id: clerkB.userId }, { $set: { name: "李小華" } });

    await formOk(api, root, CREATE_FORM, {
      input: {
        key: CHECKOUT_CONFIRM_FORM_KEY,
        moduleKey: "store",
        name: "結帳確認申請",
      },
    });
    await publishDefinition(
      api,
      root,
      CHECKOUT_CONFIRM_FORM_KEY,
      definitionOf([
        field(CHECKOUT_FIELD_KEYS.branch, "text"),
        field(CHECKOUT_FIELD_KEYS.type, "select", {
          options: {
            kind: "static",
            items: [
              { value: "shift", label: "交班", order: 1, enabled: true },
              { value: "daily", label: "日結", order: 2, enabled: true },
            ],
          },
        }),
        field(CHECKOUT_FIELD_KEYS.cashPoint, "text"),
        field(CHECKOUT_FIELD_KEYS.successor, "reference", {
          source: { provider: "user", labelField: "name" },
        }),
        field(CHECKOUT_FIELD_KEYS.leftForNext, "number"),
        field(CHECKOUT_FIELD_KEYS.draft, "multiline", {
          rules: { required: true },
        }),
      ]),
      null,
    );
    await formOk(api, root, ASSIGN, {
      input: {
        formKey: CHECKOUT_CONFIRM_FORM_KEY,
        tenantOrgIds: [String(tenant)],
      },
    });
    world = { api, connection, admin } as unknown as World;
    // 兩關照開通腳本(`onboarding/form-workflows/checkout-confirm.ts`):接班人確認(日結或沒有接班人跳過)、
    // 店長審核(交班且有接班人跳過)
    const successorStep: StepDef = reviewStep(
      "successor",
      {
        kind: "field",
        formKey: CHECKOUT_CONFIRM_FORM_KEY,
        fieldKey: CHECKOUT_FIELD_KEYS.successor,
      },
      {
        skipWhen: {
          or: [
            { "==": [{ var: CHECKOUT_FIELD_KEYS.type }, "daily"] },
            { "!": { var: CHECKOUT_FIELD_KEYS.successor } },
          ],
        },
      },
    );
    const managerStep: StepDef = reviewStep(
      "store_manager",
      roleSource(managerRole),
      {
        skipWhen: {
          and: [
            { "==": [{ var: CHECKOUT_FIELD_KEYS.type }, "shift"] },
            { "!!": { var: CHECKOUT_FIELD_KEYS.successor } },
          ],
        },
      },
    );
    await publishWorkflow(world, "checkout_flow", {
      steps: [successorStep, managerStep],
      checkFormKey: CHECKOUT_CONFIRM_FORM_KEY,
    });
    await bindForm(world, "checkout_flow", CHECKOUT_CONFIRM_FORM_KEY);
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  it("守門:抽屜應有登記的來源 = 應有現金逐項涵蓋的來源(新登記來源沒同步分項就紅)", () => {
    expect(drawerCashSourceNames().toSorted(byName)).toEqual(
      EXPECTED_CASH_SOURCE_NAMES.toSorted(byName),
    );
  });

  it("應有現金公式(規格 6.9)每一項各一筆:期初 + 銷售 − 兌獎 − 投庫 + 出庫 − 調貨支出 + 調貨收入 − 批售支出 + 批售收入 − 退貨退款 ± 現金更正;只算已完成、不含事後更正;與看板的應有相等", async () => {
    now("12:00");
    const shiftId = await openShift(counter, clerkA.userId, 3000);
    const { bookId } = await counterBook(counter);
    await sell(clerkA, counter, bookId, ["001", "002"]);
    await redemption(shiftId, counter, "031", 200);
    // 班開著時撤銷的兌獎不算;交班後才撤銷的仍算(事後更正另計)
    await redemption(shiftId, counter, "032", 500, {
      status: "revoked",
      revokedAt: taipei("11:00"),
    });
    await movement(shiftId, counter, "deposit", "drawer", "vault", 500);
    await movement(shiftId, counter, "withdraw", "vault", "drawer", 300);
    await movement(shiftId, counter, "transfer_out", "drawer", "external", 100);
    await movement(shiftId, counter, "transfer_in", "external", "drawer", 150);
    await movement(shiftId, counter, "wholesale_in", "external", "drawer", 70);
    await movement(shiftId, counter, "wholesale_out", "drawer", "external", 70);
    await movement(shiftId, counter, "refund", "drawer", "external", 200);
    await movement(
      shiftId,
      counter,
      "correction_increase",
      "external",
      "drawer",
      50,
    );
    await movement(
      shiftId,
      counter,
      "correction_decrease",
      "drawer",
      "external",
      20,
    );
    // 事後更正(指向這一班)不算結帳時的應有
    await movement(
      shiftId,
      counter,
      "correction_increase",
      "external",
      "drawer",
      999,
      {
        postCloseOf: shiftId,
      },
    );

    const data = await wizard(clerkA, shiftId);
    expect(data.shift).toMatchObject({
      cashPoint: { name: "店內櫃台" },
      openedBy: { name: "王小明" },
      closed: false,
    });
    expect(data.canSubmit).toBe(true);
    expect(data.canSkipStocktake).toBe(false);
    const byKind = Object.fromEntries(
      data.expectedItems.map((item) => [item.kind, item]),
    );
    expect(byKind.opening).toMatchObject({ amount: 3000 });
    expect(byKind.sales).toMatchObject({ count: 2, amount: 400 });
    expect(byKind.redemptions).toMatchObject({ count: 1, amount: -200 });
    expect(byKind.deposits).toMatchObject({ count: 1, amount: -500 });
    expect(byKind.withdrawals).toMatchObject({ count: 1, amount: 300 });
    expect(byKind.transfer_out).toMatchObject({ count: 1, amount: -100 });
    expect(byKind.transfer_in).toMatchObject({ count: 1, amount: 150 });
    expect(byKind.wholesale_in).toMatchObject({ count: 1, amount: 70 });
    expect(byKind.wholesale_out).toMatchObject({ count: 1, amount: -70 });
    expect(byKind.refunds).toMatchObject({ count: 1, amount: -200 });
    expect(byKind.corrections).toMatchObject({ count: 2, amount: 30 });
    expect(data.expected).toBe(2880);
    expect(await expectedOfBoard(shiftId)).toBe(2880);
    // 第 ② 步:這一班有效的兌獎
    expect(data.redemptions).toEqual([
      { ticketLabel: "5164-056527-031", prizeAmount: 200 },
    ]);
    expect(data.redemptionTotal).toBe(200);
    // 接班人候選:這家店的人,不含自己
    expect(data.successorOptions.map((option) => option.name)).toContain(
      "李小華",
    );
    expect(data.successorOptions.map((option) => option.id)).not.toContain(
      String(clerkA.userId),
    );
    // 精靈只讀:看過不留任何資料
    expect(
      await connection
        .collection(LOTTERY_CHECKOUTS_COLLECTION)
        .countDocuments(),
    ).toBe(0);

    // 沒有 store.checkout → 看不到精靈
    expect(
      await errorOf(viewer, WIZARD, { shiftId: String(shiftId) }),
    ).toMatchObject({ code: "FORBIDDEN" });
    // 別人的班、不是店長 → 不能送出;店長可以
    const asSuccessor = await wizard(clerkB, shiftId);
    expect(asSuccessor.canSubmit).toBe(false);
    const asManager = await wizard(manager, shiftId);
    expect(asManager.canSubmit).toBe(true);
    // 店長代結:這一班的負責人也不在接班人候選裡(接班人 = 下一班的人)
    expect(asManager.successorOptions.map((option) => option.id)).not.toContain(
      String(clerkA.userId),
    );
    expect(
      await submitBlocked(clerkB, draftOf(shiftId, counter, 2880)),
    ).toMatchObject({ code: "FORBIDDEN", reason: CHECKOUT_REASONS.forbidden });
    // 接班人不能是申請人、不能是這一班的負責人、不能是別家店的人
    const handoverTo = (who: Person) =>
      draftOf(shiftId, counter, 2880, {
        leftForNext: 1000,
        successorId: String(who.userId),
      });
    expect(await submitBlocked(clerkA, handoverTo(clerkA))).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.successorSelf,
    });
    expect(await submitBlocked(manager, handoverTo(clerkA))).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.successorSelf,
    });
    // 別家店的人:使用者參照欄位先擋(不在操作者可見範圍 → VALIDATION_FAILED);`CHECKOUT_SUCCESSOR_INVALID` 是第二道
    expect(await submitBlocked(clerkA, handoverTo(outsider))).toMatchObject({
      code: "VALIDATION_FAILED",
    });
    // 留給下一班不能超過實點
    expect(
      await submitBlocked(
        clerkA,
        draftOf(shiftId, counter, 2880, {
          leftForNext: 2881,
          successorId: String(clerkB.userId),
        }),
      ),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.leftExceedsCounted,
    });
    // 這一題不送出:直接結束這一班,讓後面的題目能在同一個收銀點開班
    await connection
      .collection(LOTTERY_SHIFTS_COLLECTION)
      .updateOne({ _id: shiftId }, { $set: { closedAt: taipei("12:30") } });
  });

  it("留給下一班 > 0 沒接班人 → 擋下;差額不為 0 沒原因 → 擋下;沒有接班人(0)→ 接班人那一關跳過、由店長審核;駁回、作廢一律擋下", async () => {
    now("13:00");
    const shiftId = await openShift(stall, clerkA.userId, 2000);
    expect(
      await submitBlocked(
        clerkA,
        draftOf(shiftId, stall, 2000, { leftForNext: 500 }),
      ),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.leftMustBeZero,
    });
    expect(
      await submitBlocked(clerkA, draftOf(shiftId, stall, 1950)),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.reasonRequired,
    });
    // 跳過盤點要 store.skip-stocktake
    expect(
      await submitBlocked(
        clerkA,
        draftOf(shiftId, stall, 2000, {
          stocktake: {
            mode: "skip",
            reasonKey: "short-staffed",
            reasonNote: null,
          },
        }),
      ),
    ).toMatchObject({ code: "FORBIDDEN", reason: CHECKOUT_REASONS.forbidden });

    const submitted = await submitOk(
      clerkA,
      draftOf(shiftId, stall, 1950, { diffReasonKey: "wrong-change" }),
    );
    expect(await stepsOf(submitted.id)).toMatchObject({
      successor: "skipped",
      store_manager: "active",
    });
    expect(await checkoutOf(submitted.id)).toMatchObject({
      status: "pending",
      expected: 2000,
      counted: 1950,
      difference: -50,
      diffReason: "找錯錢",
      leftForNext: 0,
      successorId: null,
      stocktakeMode: "new",
    });
    // 這一班結束;盤點單(交班)在同一個交易建立
    expect(await shiftOf(shiftId)).toMatchObject({
      closedAt: taipei("13:00"),
    });
    expect(
      await connection
        .collection(LOTTERY_STOCKTAKES_COLLECTION)
        .findOne({ submissionId: new Types.ObjectId(submitted.id) }),
    ).toMatchObject({ type: "shift", status: "pending" });
    // 送出後這一班已有審核中的結帳 → 再送擋下
    expect(
      await submitBlocked(clerkA, draftOf(shiftId, stall, 2000)),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.pendingExists,
    });

    // 駁回一律擋下
    const task = await pendingTaskOf(world, manager, submitted.id);
    const rejected = await gql(manager, DECIDE, {
      input: {
        taskId: task.id,
        expectedEditVersion: task.editVersion,
        decision: "REJECT",
        comment: "理由",
      },
    });
    expect(rejected.errors?.[0]?.extensions).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.rejectForbidden,
    });
    // 作廢一律擋下(完成後也一樣)
    await decideOn(world, manager, submitted.id, "APPROVE");
    expect(await checkoutOf(submitted.id)).toMatchObject({
      status: "confirmed",
      confirmedBy: manager.userId,
    });
    expect(
      await connection
        .collection(LOTTERY_STOCKTAKES_COLLECTION)
        .findOne({ submissionId: new Types.ObjectId(submitted.id) }),
    ).toMatchObject({ status: "confirmed" });
    // 核准完成後這一班已結束,不能再送交班結帳
    expect(
      await submitBlocked(clerkA, draftOf(shiftId, stall, 2000)),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.shiftClosed,
    });
    const voided = await gql(clerkA, VOID, {
      input: {
        id: submitted.id,
        expectedEditVersion: await editVersionOf(submitted.id),
        reasonNote: "結錯",
      },
    });
    expect(voided.errors?.[0]?.extensions).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.voidForbidden,
    });

    // 列表(待審核篩選已沒有它)與檢視頁
    const list = await ok<{
      lotteryCheckouts: {
        total: number;
        items: { submissionId: string; submissionStatus: string }[];
      };
    }>(clerkA, LIST, { input: { orgId: String(xinyi), status: "completed" } });
    expect(list.lotteryCheckouts.items).toContainEqual(
      expect.objectContaining({
        submissionId: submitted.id,
        submissionStatus: "completed",
      }),
    );
    const detail = await ok<{
      lotteryCheckout: {
        status: string;
        diffReason: string | null;
        cashPointPrinterId: string | null;
        shiftOpenedAt: string | null;
        shiftClosedAt: string | null;
      };
    }>(manager, DETAIL, { submissionId: submitted.id });
    expect(detail.lotteryCheckout).toMatchObject({
      status: "confirmed",
      diffReason: "找錯錢",
    });
    // 58mm 結帳單的「班次」= 開班 ~ 結束;收銀點沒設定印表機 = null(列印用分店預設)
    const shift = await shiftOf(shiftId);
    expect(detail.lotteryCheckout).toMatchObject({
      cashPointPrinterId: null,
      shiftOpenedAt: shift?.openedAt.toISOString(),
      shiftClosedAt: shift?.closedAt?.toISOString(),
    });
  });

  it("有接班人 → 接班人審核(店長那一關跳過);送出後同收銀點可再開班、期初 = 留給下一班;退回改金額 → 下一班期初跟著更新;核准完成", async () => {
    now("14:00");
    const shiftId = await openShift(counter, clerkA.userId, 3000);
    const draft = draftOf(shiftId, counter, 3000, {
      leftForNext: 3000,
      successorId: String(clerkB.userId),
    });
    const submitted = await submitOk(clerkA, draft);
    // 第 2 關的跳過在進關時才判斷(接班人核准後才是 skipped)
    expect(await stepsOf(submitted.id)).toMatchObject({
      successor: "active",
      store_manager: "pending",
    });
    expect(await shiftOf(shiftId)).toMatchObject({ closedAt: taipei("14:00") });
    // 這一班已有審核中的結帳 → 再送一張擋下(店長也不行)
    expect(await submitBlocked(manager, draft)).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.pendingExists,
    });

    // B 先開班:期初 = A 的「留給下一班」3,000
    const form = await ok<{
      lotteryStoreOpenShiftForm: {
        item: { plan: string; handoverAmount: number };
      };
    }>(clerkB, OPEN_FORM, { cashPointId: String(counter) });
    expect(form.lotteryStoreOpenShiftForm.item).toEqual({
      plan: "handover",
      handoverAmount: 3000,
    });
    const opened = await ok<{
      openLotteryShift: { item: { id: string; openingFloat: number } };
    }>(clerkB, OPEN, {
      input: { cashPointId: String(counter), temporaryCover: true },
    });
    expect(opened.openLotteryShift.item.openingFloat).toBe(3000);
    const shiftB = new Types.ObjectId(opened.openLotteryShift.item.id);

    // 接班人退回 → A 改留給下一班 2,500 再送出 → B 的期初跟著更新
    await decideOn(world, clerkB, submitted.id, "RETURN");
    // 記下退回時間(營運報表「期末那一刻有效的結帳單」用)
    const returned = await checkoutOf(submitted.id);
    expect(returned).toMatchObject({
      status: "returned",
      returnedAt: expect.any(Date),
      attempts: [expect.objectContaining({ returnedAt: expect.any(Date) })],
    });
    expect(
      await connection
        .collection(LOTTERY_STOCKTAKES_COLLECTION)
        .findOne({ submissionId: new Types.ObjectId(submitted.id) }),
    ).toMatchObject({ status: "returned" });
    const revised = { ...draft, leftForNext: 2500 };
    const resubmitted = await gql(clerkA, SUBMIT_SUBMISSION, {
      input: {
        id: submitted.id,
        expectedEditVersion: await editVersionOf(submitted.id),
        values: valuesOf(revised),
      },
    });
    expect(resubmitted.errors).toBeUndefined();
    expect(await checkoutOf(submitted.id)).toMatchObject({
      status: "pending",
      leftForNext: 2500,
      returnedAt: null,
      // 重送不改寫第一次送出的時間;多一次送出的快照
      firstSubmittedAt: returned?.firstSubmittedAt,
      attempts: [
        expect.objectContaining({ returnedAt: expect.any(Date) }),
        expect.objectContaining({ returnedAt: null }),
      ],
    });
    expect(await shiftOf(shiftB)).toMatchObject({ openingFloat: 2500 });
    expect(await expectedOfBoard(shiftB)).toBe(2500);

    await decideOn(world, clerkB, submitted.id, "APPROVE");
    expect(await stepsOf(submitted.id)).toMatchObject({
      successor: "completed",
      store_manager: "skipped",
    });
    expect(await checkoutOf(submitted.id)).toMatchObject({
      status: "confirmed",
      confirmedBy: clerkB.userId,
    });
    const detail = await ok<{
      lotteryCheckout: {
        leftForNext: number;
        successor: { name: string } | null;
        submittedBy: { name: string } | null;
        draft: string;
      };
    }>(clerkB, DETAIL, { submissionId: submitted.id });
    expect(detail.lotteryCheckout).toMatchObject({
      leftForNext: 2500,
      successor: { name: "李小華" },
      submittedBy: { name: "王小明" },
    });
    expect(JSON.parse(detail.lotteryCheckout.draft)).toMatchObject({
      leftForNext: 2500,
      stocktake: { mode: "new" },
    });
  });

  it("盤點方式:沿用 30 分鐘內的盤點(已退回的不能沿用;超過就不能沿用)、店長跳過盤點要原因(報表標示用 skipReason);退回後改成跳過 → 自己建立的盤點單不留", async () => {
    now("15:00");
    const shiftId = await openShift(stall, clerkA.userId, 1000);
    // 14:50 開始盤的全店盤點(已確認)可以沿用;14:55 開始盤的(已退回)最新但不能沿用
    const stocktakeSubmissionId = new Types.ObjectId();
    const returnedSubmissionId = new Types.ObjectId();
    const stocktakeDoc = (
      submissionId: Types.ObjectId,
      status: "confirmed" | "returned",
      startedAt: Date,
    ) => ({
      orgId: xinyi,
      tenantId: tenant,
      type: "adhoc",
      status,
      scopeCashPointId: null,
      startedAt,
      submittedBy: clerkA.userId,
      submittedAt: taipei("14:56"),
      confirmedAt: status === "confirmed" ? taipei("14:57") : null,
      confirmedBy: status === "confirmed" ? manager.userId : null,
      submissionId,
      lines: [],
      unopenedLines: [],
      lostReviewLines: [],
      summary: {
        books: 0,
        backfillCount: 0,
        backfillAmount: 0,
        newInvestigate: 0,
        flagged: 0,
        confirmLost: 0,
        confirmLostCost: 0,
      },
      version: 0,
      moduleKey: "store",
      ...base(),
    });
    await connection
      .collection(LOTTERY_STOCKTAKES_COLLECTION)
      .insertMany([
        stocktakeDoc(stocktakeSubmissionId, "confirmed", taipei("14:50")),
        stocktakeDoc(returnedSubmissionId, "returned", taipei("14:55")),
      ]);
    expect(
      await submitBlocked(
        clerkA,
        draftOf(shiftId, stall, 1000, {
          stocktake: {
            mode: "reuse",
            submissionId: String(returnedSubmissionId),
          },
        }),
      ),
    ).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.stocktakeNotReusable,
    });
    const within = await wizard(clerkA, shiftId);
    expect(within.reusableStocktake).toEqual({
      submissionId: String(stocktakeSubmissionId),
      scopeName: null,
    });
    const reuse = draftOf(shiftId, stall, 1000, {
      stocktake: { mode: "reuse", submissionId: String(stocktakeSubmissionId) },
    });
    // 15:25 超過 30 分鐘 → 不能沿用
    now("15:25");
    const later = await wizard(clerkA, shiftId);
    expect(later.reusableStocktake).toBeNull();
    expect(await submitBlocked(clerkA, reuse)).toMatchObject({
      code: "FORBIDDEN",
      reason: CHECKOUT_REASONS.stocktakeNotReusable,
    });
    // 店長先「現在盤點」送出(接班人 B)→ B 退回 → 改成跳過盤點(原因必填)再送出:自己建立的那張盤點單不留
    const asManager = await wizard(manager, shiftId);
    expect(asManager.canSkipStocktake).toBe(true);
    const handover = { leftForNext: 500, successorId: String(clerkB.userId) };
    const submitted = await submitOk(
      manager,
      draftOf(shiftId, stall, 1000, handover),
    );
    const ownStocktake = { submissionId: new Types.ObjectId(submitted.id) };
    expect(
      await connection
        .collection(LOTTERY_STOCKTAKES_COLLECTION)
        .findOne(ownStocktake),
    ).toMatchObject({ type: "shift", status: "pending", deletedAt: null });
    await decideOn(world, clerkB, submitted.id, "RETURN");
    const resubmitted = await gql(manager, SUBMIT_SUBMISSION, {
      input: {
        id: submitted.id,
        expectedEditVersion: await editVersionOf(submitted.id),
        values: valuesOf(
          draftOf(shiftId, stall, 1000, {
            ...handover,
            stocktake: {
              mode: "skip",
              reasonKey: "short-staffed",
              reasonNote: null,
            },
          }),
        ),
      },
    });
    expect(resubmitted.errors).toBeUndefined();
    expect(await checkoutOf(submitted.id)).toMatchObject({
      status: "pending",
      stocktakeMode: "skip",
      stocktakeId: null,
      skipReasonKey: "short-staffed",
      skipReason: "人力不足",
    });
    expect(
      await connection
        .collection(LOTTERY_STOCKTAKES_COLLECTION)
        .findOne(ownStocktake),
    ).toMatchObject({ deletedAt: expect.any(Date) });
    const detail = await ok<{
      lotteryCheckout: { stocktakeMode: string; skipReason: string | null };
    }>(clerkA, DETAIL, { submissionId: submitted.id });
    expect(detail.lotteryCheckout).toEqual(
      expect.objectContaining({
        stocktakeMode: "skip",
        skipReason: "人力不足",
      }),
    );
  });

  it("張數店(張數店規格 8.1、8.5a、13.2;Figma CS-12、ST-01-2):交班不能跳過盤點(有 store.skip-stocktake 也一樣,後端擋);全店盤點中各台不能交班", async () => {
    now("16:00");
    const shiftId = await openShift(stall, clerkA.userId, 1000);
    const modes = connection.collection(LOTTERY_STORE_COUNT_MODES_COLLECTION);
    await modes.insertOne({
      orgId: xinyi,
      tenantId: tenant,
      mode: "count",
      since: taipei("08:00"),
      lastRenumberAt: null,
      lastRenumberStocktakeId: null,
      history: [],
      movePauses: [],
      stocktakeSessions: [],
      version: 0,
      moduleKey: "store",
      ...base(),
    });
    try {
      // 編號店可以跳過的店長,在張數店的精靈看不到 [跳過]
      const managerWizard = await wizard(manager, shiftId);
      expect(managerWizard.canSkipStocktake).toBe(false);
      expect(
        await submitBlocked(
          manager,
          draftOf(shiftId, stall, 1000, {
            stocktake: {
              mode: "skip",
              reasonKey: "short-staffed",
              reasonNote: null,
            },
          }),
        ),
      ).toMatchObject({ reason: CHECKOUT_REASONS.skipNotAllowed });

      // 全店盤點中(登記全部收銀點與庫存)→ 交班被擋;登記失效(1 小時沒操作)後就可以
      await modes.updateOne(
        { orgId: xinyi },
        {
          $set: {
            stocktakeSessions: [
              {
                sessionId: "whole",
                type: "adhoc",
                cashPointIds: [counter, stall, null],
                by: clerkB.userId,
                startedAt: taipei("15:50"),
                lastActiveAt: taipei("15:55"),
                draft: null,
                endedAt: null,
                endedBy: null,
              },
            ],
          },
        },
      );
      const reuse = draftOf(shiftId, stall, 1000, {
        stocktake: {
          mode: "skip",
          reasonKey: "short-staffed",
          reasonNote: null,
        },
      });
      expect(await submitBlocked(manager, reuse)).toMatchObject({
        reason: CHECKOUT_REASONS.stocktakeInProgress,
      });
      now("16:56");
      expect(await submitBlocked(manager, reuse)).toMatchObject({
        reason: CHECKOUT_REASONS.skipNotAllowed,
      });
    } finally {
      await modes.deleteOne({ orgId: xinyi });
    }
  });

  it("張數店的兌獎合計(客戶回饋 2026-12、M-1;Figma CS-30a/b):精靈要求填;沒填 / 小於已登記 → 擋下;送出快照多一列「未逐張登記的兌獎」、應有扣掉整個合計;編號店不能填", async () => {
    now("17:00");
    // 前面的測試留下的班先結束(同一個收銀點只能有一個開著的班)
    await connection
      .collection(LOTTERY_SHIFTS_COLLECTION)
      .updateMany({ closedAt: null }, { $set: { closedAt: taipei("16:59") } });
    const numberedShift = await openShift(counter, clerkA.userId, 1000);
    const numberedWizard = await wizard(clerkA, numberedShift);
    expect(numberedWizard.requiresRedemptionTotal).toBe(false);
    expect(
      await submitBlocked(
        clerkA,
        draftOf(numberedShift, counter, 1000, { redemptionTotal: 0 }),
      ),
    ).toMatchObject({ reason: CHECKOUT_REASONS.invalid });

    const shiftId = await openShift(stall, clerkA.userId, 20_000);
    await redemption(shiftId, stall, "041", 1000);
    await redemption(shiftId, stall, "042", 200);
    const modes = connection.collection(LOTTERY_STORE_COUNT_MODES_COLLECTION);
    await modes.insertOne({
      orgId: xinyi,
      tenantId: tenant,
      mode: "count",
      since: taipei("08:00"),
      lastRenumberAt: null,
      lastRenumberStocktakeId: null,
      history: [],
      movePauses: [],
      stocktakeSessions: [],
      version: 0,
      moduleKey: "store",
      ...base(),
    });
    // 張數店不能跳過盤點:沿用 16:50 開始盤的全店盤點(已確認)
    const stocktakeSubmissionId = new Types.ObjectId();
    await connection.collection(LOTTERY_STOCKTAKES_COLLECTION).insertOne({
      orgId: xinyi,
      tenantId: tenant,
      type: "adhoc",
      status: "confirmed",
      scopeCashPointId: null,
      startedAt: taipei("16:50"),
      submittedBy: clerkA.userId,
      submittedAt: taipei("16:55"),
      confirmedAt: taipei("16:56"),
      confirmedBy: manager.userId,
      submissionId: stocktakeSubmissionId,
      lines: [],
      unopenedLines: [],
      lostReviewLines: [],
      summary: {
        books: 0,
        backfillCount: 0,
        backfillAmount: 0,
        newInvestigate: 0,
        flagged: 0,
        confirmLost: 0,
        confirmLostCost: 0,
      },
      version: 0,
      moduleKey: "store",
      ...base(),
    });
    const countDraft = (extra: Partial<CheckoutDraft> = {}) =>
      draftOf(shiftId, stall, 8000, {
        stocktake: {
          mode: "reuse",
          submissionId: String(stocktakeSubmissionId),
        },
        ...extra,
      });
    try {
      const data = await wizard(clerkA, shiftId);
      expect(data.requiresRedemptionTotal).toBe(true);
      expect(data.redemptionTotal).toBe(1200);
      // 應有 = 20,000 − 1,200;合計 12,000 → 應有 20,000 − 12,000 = 8,000
      expect(data.expected).toBe(18_800);
      expect(await submitBlocked(clerkA, countDraft())).toMatchObject({
        reason: CHECKOUT_REASONS.redemptionTotalRequired,
      });
      expect(
        await submitBlocked(clerkA, countDraft({ redemptionTotal: 1199 })),
      ).toMatchObject({
        reason: CHECKOUT_REASONS.redemptionTotalBelowRegistered,
      });

      const submission = await submitOk(
        clerkA,
        countDraft({ redemptionTotal: 12_000 }),
      );
      const checkout = await checkoutOf(submission.id);
      expect(checkout).toMatchObject({
        redemptionTotal: 12_000,
        expected: 8000,
        difference: 0,
      });
      expect(
        checkout?.expectedItems
          .filter((item) => item.kind.includes("redemptions"))
          .map((item) => [item.kind, item.amount]),
      ).toEqual([
        ["redemptions", -1200],
        ["unregistered_redemptions", -10_800],
      ]);
      // 第 17 章 #15:張數店同樣寫交班投庫 = 實點 8,000 − 留給下一班 0
      const handover = await connection
        .collection<{ type: string; from: string; to: string; amount: number }>(
          LOTTERY_CASH_MOVEMENTS_COLLECTION,
        )
        .find({ refId: new Types.ObjectId(submission.id) })
        .toArray();
      expect(
        handover.map((row) => [row.type, row.from, row.to, row.amount]),
      ).toEqual([["deposit", "drawer", "vault", 8000]]);
    } finally {
      await modes.deleteOne({ orgId: xinyi });
    }
  });

  it("交班第 ③ 步申報(客戶回饋 2026-12;Figma ST-18-2):應有 + 電腦型(銷售 − 兌獎)+ 運彩結餘 − 代墊 + 應付客戶;別家店的帳戶 / 金額 0 → 擋下;核准後才記客戶代墊款帳戶(交易時間 = 送出時間)", async () => {
    now("18:00");
    await connection
      .collection(LOTTERY_SHIFTS_COLLECTION)
      .updateMany({ closedAt: null }, { $set: { closedAt: taipei("17:59") } });
    const daan = await createOrg(connection, {
      name: "大安店",
      parentId: tenant,
    });
    const accounts = connection.collection(
      LOTTERY_CUSTOMER_ADVANCE_ACCOUNTS_COLLECTION,
    );
    const accountOf = async (orgId: Types.ObjectId, name: string) => {
      const { insertedId } = await accounts.insertOne({
        orgId,
        tenantId: tenant,
        name,
        phone: null,
        status: "active",
        note: null,
        moduleKey: "accounts",
        ...base(),
      });
      return insertedId;
    };
    const chen = await accountOf(xinyi, "陳先生");
    const wang = await accountOf(xinyi, "王小姐");
    const elsewhere = await accountOf(daan, "林太太");

    const shiftId = await openShift(counter, clerkA.userId, 10_000);
    const chenRow = {
      accountId: String(chen),
      direction: "advance" as const,
      amount: 3000,
      note: "代買運彩",
    };
    const rows = [
      chenRow,
      {
        accountId: String(wang),
        direction: "payable" as const,
        amount: 500,
        note: null,
      },
    ];
    // 10,000 + (8,000 − 1,500) + 10,000 − 3,000 + 500 = 24,000
    const declaredDraft = (
      advances: NonNullable<CheckoutDraft["declared"]>["customerAdvances"],
    ) => draftOf(shiftId, counter, 24_000, { declared: declaredOf(advances) });

    expect(
      await submitBlocked(
        clerkA,
        declaredDraft([{ ...chenRow, accountId: String(elsewhere) }]),
      ),
    ).toMatchObject({
      reason: CHECKOUT_REASONS.customerAdvanceAccountNotUsable,
    });
    expect(
      await submitBlocked(clerkA, declaredDraft([{ ...chenRow, amount: 0 }])),
    ).toMatchObject({ reason: CHECKOUT_REASONS.declaredInvalid });

    const submitted = await submitOk(clerkA, declaredDraft(rows));
    const checkout = await checkoutOf(submitted.id);
    expect(checkout).toMatchObject({
      expected: 24_000,
      difference: 0,
      declared: {
        computerSales: 8000,
        computerRedemptions: 1500,
        giftTotal: 0,
        sportsBalance: 10_000,
        customerAdvances: [
          expect.objectContaining({ accountName: "陳先生", amount: 3000 }),
          expect.objectContaining({ accountName: "王小姐", amount: 500 }),
        ],
      },
      // 營運報表「交班申報」區塊看每一次送出的合計
      attempts: [
        expect.objectContaining({
          declared: {
            computerSales: 8000,
            computerRedemptions: 1500,
            giftTotal: 0,
            sportsBalance: 10_000,
            advanceCount: 1,
            advanceAmount: 3000,
            payableCount: 1,
            payableAmount: 500,
          },
        }),
      ],
    });
    expect(
      checkout?.expectedItems
        .slice(-4)
        .map((item) => [item.kind, item.count, item.amount]),
    ).toEqual([
      ["computer_lottery", 0, 6500],
      ["gifts", 0, 0],
      ["sports_lottery", 0, 10_000],
      ["customer_advances", 2, -2500],
    ]);
    const transactions = connection.collection(
      LOTTERY_CUSTOMER_ADVANCE_TRANSACTIONS_COLLECTION,
    );
    // 核准前不記帳
    expect(
      await transactions.countDocuments({ checkoutId: checkout?._id }),
    ).toBe(0);

    now("18:30");
    await decideOn(world, manager, submitted.id, "APPROVE");
    expect(
      await transactions
        .find({ checkoutId: checkout?._id })
        .sort({ amount: -1 })
        .toArray(),
    ).toEqual([
      expect.objectContaining({
        accountId: chen,
        type: "advance",
        amount: 3000,
        source: "checkout",
        occurredAt: taipei("18:00"),
        shiftId,
        note: "代買運彩",
      }),
      expect.objectContaining({
        accountId: wang,
        type: "payable",
        amount: 500,
        occurredAt: taipei("18:00"),
      }),
    ]);
    const detail = await ok<{
      lotteryCheckout: { draft: string };
    }>(manager, DETAIL, { submissionId: submitted.id });
    // 退回後再送出時精靈帶回申報
    expect(JSON.parse(detail.lotteryCheckout.draft)).toMatchObject({
      declared: declaredOf(rows),
    });
    // 檢視頁的申報區塊(帶送出當下的帳戶名)
    const view = await ok<DeclaredDetailData>(manager, DECLARED_DETAIL, {
      submissionId: submitted.id,
    });
    expect(view.lotteryCheckout.declared).toEqual({
      computerSales: 8000,
      computerRedemptions: 1500,
      giftTotal: 0,
      sportsBalance: 10_000,
      customerAdvances: [
        {
          accountId: String(chen),
          accountName: "陳先生",
          direction: "advance",
          amount: 3000,
          note: "代買運彩",
        },
        {
          accountId: String(wang),
          accountName: "王小姐",
          direction: "payable",
          amount: 500,
          note: null,
        },
      ],
    });
  });

  it("交班第 ③ 步全部留白(= 0;E2E 劇本 2)經表單送出 → 檢視頁讀得到申報(全 0);舊結帳單沒有申報(null / 缺席)→ 檢視頁 declared = null", async () => {
    now("19:00");
    await connection
      .collection(LOTTERY_SHIFTS_COLLECTION)
      .updateMany({ closedAt: null }, { $set: { closedAt: taipei("18:59") } });
    const zero = {
      computerSales: 0,
      computerRedemptions: 0,
      giftTotal: 0,
      sportsBalance: 0,
      customerAdvances: [],
    };
    const zeroShift = await openShift(counter, clerkA.userId, 600);
    const zeroSubmitted = await submitOk(
      clerkA,
      draftOf(zeroShift, counter, 600, { declared: zero }),
    );
    expect(await checkoutOf(zeroSubmitted.id)).toMatchObject({
      declared: zero,
      attempts: [
        expect.objectContaining({
          declared: {
            computerSales: 0,
            computerRedemptions: 0,
            giftTotal: 0,
            sportsBalance: 0,
            advanceCount: 0,
            advanceAmount: 0,
            payableCount: 0,
            payableAmount: 0,
          },
        }),
      ],
    });
    const zeroView = await ok<DeclaredDetailData>(clerkA, DECLARED_DETAIL, {
      submissionId: zeroSubmitted.id,
    });
    expect(zeroView.lotteryCheckout).toEqual({ expected: 600, declared: zero });

    // 舊結帳單:申報是 null,或整個欄位缺席(這輪以前建立的)
    const legacyShift = await openShift(stall, clerkA.userId, 300);
    const legacySubmitted = await submitOk(
      clerkA,
      draftOf(legacyShift, stall, 300),
    );
    expect(await checkoutOf(legacySubmitted.id)).toMatchObject({
      declared: null,
    });
    const legacyView = async () => {
      const data = await ok<DeclaredDetailData>(clerkA, DECLARED_DETAIL, {
        submissionId: legacySubmitted.id,
      });
      return data.lotteryCheckout.declared;
    };
    expect(await legacyView()).toBeNull();
    await connection
      .collection(LOTTERY_CHECKOUTS_COLLECTION)
      .updateOne(
        { submissionId: new Types.ObjectId(legacySubmitted.id) },
        { $unset: { declared: "", "attempts.$[].declared": "" } },
      );
    expect(await legacyView()).toBeNull();
  });

  function handoverRowsOf(submissionId: string) {
    return connection
      .collection<{
        _id: Types.ObjectId;
        type: string;
        from: string;
        to: string;
        amount: number;
        shiftId: Types.ObjectId | null;
        cashPointId: Types.ObjectId | null;
        refType: string | null;
        reversalOf: Types.ObjectId | null;
        note: string | null;
      }>(LOTTERY_CASH_MOVEMENTS_COLLECTION)
      .find({ refId: new Types.ObjectId(submissionId) })
      .sort({ _id: 1 })
      .toArray();
  }

  async function newPoint(order: number): Promise<Types.ObjectId> {
    const { insertedId } = await connection
      .collection(LOTTERY_CASH_POINTS_COLLECTION)
      .insertOne({
        orgId: xinyi,
        tenantId: tenant,
        positionKey: `position-handover-${String(order)}`,
        name: `交班投庫櫃台 ${String(order)}`,
        order,
        enabled: true,
        printerId: null,
        note: null,
        moduleKey: "master-data",
        ...base(),
      });
    return insertedId;
  }

  /** 期初 5,000、售出 10 張(2,000)、電腦型 8,000 − 1,500 → 應有 13,500。 */
  async function shiftWithSales(point: Types.ObjectId, at: string) {
    now(at);
    const shiftId = await openShift(point, clerkA.userId, 5000);
    const book = await counterBook(point);
    await sell(
      clerkA,
      point,
      book.bookId,
      Array.from({ length: 10 }, (_, index) =>
        String(index + 1).padStart(3, "0"),
      ),
    );
    return shiftId;
  }

  describe("交班投庫(規格 6.9;第 17 章 #8–#13)", () => {
    const VAULT = /* GraphQL */ `
      query Vault($orgId: ID!) {
        lotteryStoreBoard(orgId: $orgId) {
          item {
            vaultExpected
          }
        }
      }
    `;
    const declaredComputer = {
      computerSales: 8000,
      computerRedemptions: 1500,
      giftTotal: 0,
      sportsBalance: 0,
      customerAdvances: [],
    };

    async function vaultNow(): Promise<number> {
      const data = await ok<{
        lotteryStoreBoard: { item: { vaultExpected: number } };
      }>(manager, VAULT, { orgId: String(xinyi) });
      return data.lotteryStoreBoard.item.vaultExpected;
    }

    it("#8 #12 #13 有接班人:送出寫投庫 = 實點 − 留給下一班(不算進這一班的應有);核准不再寫;退回金額沒變保留、改金額沖正重寫;下一班期初跟著", async () => {
      const point = await newPoint(31);
      const shiftId = await shiftWithSales(point, "20:00");
      const before = await wizard(clerkA, shiftId);
      const vaultBefore = await vaultNow();
      const draft = draftOf(shiftId, point, 13_500, {
        declared: declaredComputer,
        leftForNext: 5000,
        successorId: String(clerkB.userId),
      });

      now("20:10");
      const submitted = await submitOk(clerkA, draft);
      expect(await checkoutOf(submitted.id)).toMatchObject({
        expected: 13_500,
        counted: 13_500,
        difference: 0,
      });
      const [deposit, ...others] = await handoverRowsOf(submitted.id);
      expect(others).toEqual([]);
      expect(deposit).toMatchObject({
        type: "deposit",
        from: "drawer",
        to: "vault",
        amount: 8500,
        shiftId,
        cashPointId: point,
        refType: CHECKOUT_HANDOVER_REF_TYPE,
        reversalOf: null,
        occurredAt: taipei("20:10"),
      });
      expect(deposit?.note).toMatch(/^交班結帳/);
      expect(await vaultNow()).toBe(vaultBefore + 8500);

      // B 先開班:期初 = 留給下一班 5,000
      now("20:15");
      const opened = await ok<{
        openLotteryShift: { item: { id: string; openingFloat: number } };
      }>(clerkB, OPEN, {
        input: { cashPointId: String(point), temporaryCover: true },
      });
      const shiftB = new Types.ObjectId(opened.openLotteryShift.item.id);
      expect(opened.openLotteryShift.item.openingFloat).toBe(5000);
      expect(await expectedOfBoard(shiftB)).toBe(5000);

      // #12 退回:精靈的應有不扣交班投庫;照原金額再送出 → 保留原本那一筆
      await decideOn(world, clerkB, submitted.id, "RETURN");
      const afterReturn = await wizard(clerkA, shiftId);
      expect(afterReturn.expected).toBe(before.expected);
      expect(
        afterReturn.expectedItems.find((item) => item.kind === "deposits"),
      ).toMatchObject({ count: 0, amount: 0 });
      now("20:20");
      const same = await gql(clerkA, SUBMIT_SUBMISSION, {
        input: {
          id: submitted.id,
          expectedEditVersion: await editVersionOf(submitted.id),
          values: valuesOf(draft),
        },
      });
      expect(same.errors).toBeUndefined();
      expect(await checkoutOf(submitted.id)).toMatchObject({
        expected: 13_500,
        difference: 0,
      });
      const written = await handoverRowsOf(submitted.id);
      expect(written.map((row) => row.amount)).toEqual([8500]);
      expect(await vaultNow()).toBe(vaultBefore + 8500);

      // #13 再退回、留給下一班改 4,000 → 原本那一筆沖正 + 新的 9,500;B 的期初 4,000
      await decideOn(world, clerkB, submitted.id, "RETURN");
      now("20:30");
      const revised = await gql(clerkA, SUBMIT_SUBMISSION, {
        input: {
          id: submitted.id,
          expectedEditVersion: await editVersionOf(submitted.id),
          values: valuesOf({ ...draft, leftForNext: 4000 }),
        },
      });
      expect(revised.errors).toBeUndefined();
      expect(await checkoutOf(submitted.id)).toMatchObject({
        expected: 13_500,
        difference: 0,
        leftForNext: 4000,
      });
      const rows = await handoverRowsOf(submitted.id);
      expect(
        rows.map((row) => [row.from, row.to, row.amount, row.reversalOf]),
      ).toEqual([
        ["drawer", "vault", 8500, null],
        ["vault", "drawer", 8500, rows[0]?._id],
        ["drawer", "vault", 9500, null],
      ]);
      expect(await vaultNow()).toBe(vaultBefore + 9500);
      expect(await shiftOf(shiftB)).toMatchObject({ openingFloat: 4000 });
      // 交班投庫(含沖正)不碰下一班的抽屜
      expect(await expectedOfBoard(shiftB)).toBe(4000);

      // 核准:不再寫
      now("20:40");
      await decideOn(world, clerkB, submitted.id, "APPROVE");
      expect(await checkoutOf(submitted.id)).toMatchObject({
        status: "confirmed",
      });
      expect(await handoverRowsOf(submitted.id)).toHaveLength(3);
      expect(await vaultNow()).toBe(vaultBefore + 9500);
    });

    it("#16 這一班贈送總金額:應有扣掉贈送、快照多一項「贈送」、送出快照的申報合計有贈送;交班投庫照實點", async () => {
      const point = await newPoint(34);
      const shiftId = await shiftWithSales(point, "22:00");
      const giftDraft = (giftTotal: number) =>
        draftOf(shiftId, point, 13_350, {
          declared: { ...declaredComputer, giftTotal },
          leftForNext: 5000,
          successorId: String(clerkB.userId),
        });
      expect(await submitBlocked(clerkA, giftDraft(-10))).toMatchObject({
        reason: CHECKOUT_REASONS.declaredInvalid,
      });
      now("22:10");
      // 13,500 − 贈送 150 = 13,350
      const submitted = await submitOk(clerkA, giftDraft(150));
      const checkout = await checkoutOf(submitted.id);
      expect(checkout).toMatchObject({
        expected: 13_350,
        counted: 13_350,
        difference: 0,
        declared: { giftTotal: 150 },
        attempts: [
          expect.objectContaining({
            declared: expect.objectContaining({ giftTotal: 150 }),
          }),
        ],
      });
      expect(
        checkout?.expectedItems
          .filter((item) => ["computer_lottery", "gifts"].includes(item.kind))
          .map((item) => [item.kind, item.amount]),
      ).toEqual([
        ["computer_lottery", 6500],
        ["gifts", -150],
      ]);
      const written = await handoverRowsOf(submitted.id);
      expect(written.map((row) => row.amount)).toEqual([8350]);
    });

    it("#9 #10 #11 沒有接班人 → 實點全部投庫,實點比應有多照實點(不受抽屜應有限制);實點 = 留給下一班 → 不寫", async () => {
      const point = await newPoint(32);
      const shiftId = await shiftWithSales(point, "21:00");
      const vaultBefore = await vaultNow();
      now("21:10");
      const submitted = await submitOk(
        clerkA,
        draftOf(shiftId, point, 13_600, {
          declared: declaredComputer,
          diffReasonKey: "wrong-change",
        }),
      );
      expect(await checkoutOf(submitted.id)).toMatchObject({
        expected: 13_500,
        counted: 13_600,
        difference: 100,
        leftForNext: 0,
      });
      const written = await handoverRowsOf(submitted.id);
      expect(written.map((row) => row.amount)).toEqual([13_600]);
      expect(await vaultNow()).toBe(vaultBefore + 13_600);

      // #11 這一班沒有銷售、實點 5,000 全部留給下一班 → 不寫投庫
      const quiet = await newPoint(33);
      now("21:20");
      const quietShift = await openShift(quiet, clerkA.userId, 5000);
      const kept = await submitOk(
        clerkA,
        draftOf(quietShift, quiet, 5000, {
          leftForNext: 5000,
          successorId: String(clerkB.userId),
        }),
      );
      expect(await handoverRowsOf(kept.id)).toEqual([]);
      expect(await vaultNow()).toBe(vaultBefore + 13_600);
    });
  });
});
