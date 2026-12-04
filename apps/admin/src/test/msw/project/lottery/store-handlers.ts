import { HttpResponse } from "msw";

import type {
  CollectLotteryCustomerAdvanceMutationVariables,
  DepositLotteryShiftCashMutationVariables,
  LotteryShiftInfoQueryVariables,
  LotteryStoreBoardQueryVariables,
  LotteryStoreOpenShiftFormQueryVariables,
  OpenLotteryShiftMutationVariables,
  ReassignLotteryShiftEntryMutationVariables,
  WithdrawLotteryShiftCashMutationVariables,
} from "@repo/graphql";

import { graphqlError } from "../../auth-handlers";
import { api, type server } from "../../server";
import {
  STORE_CLERK,
  type StoreBoard,
  gameTotalsOf,
  sampleOpenShiftForm,
  sampleShiftInfo,
  sampleStoreBoard,
  storeShift,
} from "./store-fixtures";

export interface StoreWorldOptions {
  board?: StoreBoard;
  /** 開班預設零用金(刮刮樂設定;第一班「從小金庫領零用金」的初值),預設 0 = 不帶入 */
  defaultFloat?: number;
  /** 這家店的排班規則「打卡需上傳照片」開著(開班視窗 [打卡] 先選照片),預設關 */
  punchPhotoRequired?: boolean;
}

export interface StoreWorld {
  handlers: Parameters<typeof server.use>;
  /** 看板的狀態(銷售的假 api `storeSalesWorld` 售出 / 撤銷時跟著改本班已售、應有現金與剩餘張數) */
  state: StoreBoard;
  inputs: {
    open: OpenLotteryShiftMutationVariables["input"][];
    deposit: DepositLotteryShiftCashMutationVariables["input"][];
    withdraw: WithdrawLotteryShiftCashMutationVariables["input"][];
    reassign: ReassignLotteryShiftEntryMutationVariables["input"][];
    /** 看板 [客戶代墊款 ▾] 的收回 / 支付(同一個 input 型別) */
    customerCollect: CollectLotteryCustomerAdvanceMutationVariables["input"][];
    customerPayout: CollectLotteryCustomerAdvanceMutationVariables["input"][];
    /** 開班視窗 [打卡] 送出的變數(排班 + 照片路徑) */
    punch: { entryId: string; photoPath?: string | null }[];
  };
}

const validation = (reason: string, fields: string[]) =>
  graphqlError("VALIDATION_FAILED", reason, { reason, fields });

/**
 * 店面管理的假 api(夾具在 `store-fixtures.ts`;規則照 `docs/modules/project/store.md`):有狀態 ——
 * 開班後看板出現那一班、投庫 / 出庫後應有現金跟著變;投庫超過抽屜應有 → `AMOUNT_EXCEEDS_DRAWER`;出庫 / 開班領零用金超過小金庫應有 → `AMOUNT_EXCEEDS_VAULT`;
 * 已開班的收銀點再開班 → `SHIFT_ALREADY_OPEN`;[客戶代墊款 ▾]:陳先生 客戶欠店 1,000、王小姐 店欠客戶 1,500,
 * 支付超過店欠客戶 → `CUSTOMER_PAYOUT_EXCEEDS_PAYABLE`、超過抽屜應有 → `AMOUNT_EXCEEDS_DRAWER`。元件測試與 mock 模式共用。
 */
export const storeWorld = ({
  board = sampleStoreBoard(),
  defaultFloat = 0,
  punchPhotoRequired = false,
}: StoreWorldOptions = {}): StoreWorld => {
  const state = structuredClone(board);
  const inputs: StoreWorld["inputs"] = {
    open: [],
    deposit: [],
    withdraw: [],
    reassign: [],
    customerCollect: [],
    customerPayout: [],
    punch: [],
  };
  const customers = [
    { id: "ca-1", name: "陳先生", balance: 1000 },
    { id: "ca-2", name: "王小姐", balance: -1500 },
  ];
  const shiftById = (id: string) =>
    state.cashPoints.find((point) => point.shift?.id === id)?.shift ?? null;
  let movements = 0;
  /** 寫了現金流水(投庫、出庫、開班領零用金)→ 回這筆流水 id(58mm 單據的 QR);收銀點沒設定印表機 */
  const shiftPayload = (id: string, wroteMovement = false) => {
    const shift = shiftById(id);
    if (wroteMovement) {
      movements += 1;
    }
    return shift === null
      ? null
      : {
          __typename: "LotteryStoreShiftPayload" as const,
          item: shift,
          movementId: wroteMovement ? `mv-${String(movements)}` : null,
          cashPointPrinterId: null,
        };
  };

  const handlers = [
    api.query("LotteryStoreBoard", ({ variables }) => {
      const { orgId } = variables as LotteryStoreBoardQueryVariables;
      return HttpResponse.json({
        data: {
          lotteryStoreBoard: {
            item: {
              ...state,
              org: { ...state.org, id: orgId },
              // 遊戲合計跟著卡片剩餘(售出 / 撤銷時卡片會變)
              cashPoints: state.cashPoints.map((point) => ({
                ...point,
                gameTotals: gameTotalsOf(point.books),
              })),
            },
          },
        },
      });
    }),
    api.query("LotteryStoreOpenShiftForm", ({ variables }) => {
      const { cashPointId } =
        variables as LotteryStoreOpenShiftFormQueryVariables;
      const point = state.cashPoints.find((item) => item.id === cashPointId);
      if (point === undefined) {
        return graphqlError("NOT_FOUND");
      }
      return HttpResponse.json({
        data: {
          lotteryStoreOpenShiftForm: {
            item: {
              ...sampleOpenShiftForm(point.id, point.name, point.positionKey),
              defaultFloat,
              punchPhotoRequired,
            },
          },
        },
      });
    }),
    api.mutation("OpenLotteryShift", ({ variables }) => {
      const { input } = variables as OpenLotteryShiftMutationVariables;
      inputs.open.push(input);
      const point = state.cashPoints.find(
        (item) => item.id === input.cashPointId,
      );
      if (point === undefined) {
        return graphqlError("NOT_FOUND");
      }
      if (point.shift != null) {
        return validation("SHIFT_ALREADY_OPEN", ["cashPointId"]);
      }
      const float = input.floatFromVault ?? 0;
      if (float > state.vaultExpected) {
        return validation("AMOUNT_EXCEEDS_VAULT", ["floatFromVault"]);
      }
      const shift = storeShift({
        id: `shift-${point.id}`,
        cashPoint: {
          __typename: "LotteryAccountsRef",
          id: point.id,
          name: point.name,
        },
        openedBy: { __typename: "LotteryAccountsRef", ...STORE_CLERK },
        openedAt: new Date().toISOString(),
        openingFloat: float,
        expectedCash: float,
        unmatchedEntry: input.temporaryCover,
      });
      point.shift = shift;
      state.myOpenShifts.push(shift);
      state.vaultExpected -= float;
      return HttpResponse.json({
        data: { openLotteryShift: shiftPayload(shift.id, float > 0) },
      });
    }),
    api.mutation("PunchLotteryShiftStart", ({ variables }) => {
      inputs.punch.push(
        variables as { entryId: string; photoPath?: string | null },
      );
      return HttpResponse.json({
        data: {
          punchLotteryShiftStart: {
            entryId: String(variables.entryId),
            at: new Date().toISOString(),
          },
        },
      });
    }),
    api.query("LotteryShiftInfo", ({ variables }) => {
      const { id } = variables as LotteryShiftInfoQueryVariables;
      const shift = shiftById(id);
      if (shift === null) {
        return graphqlError("NOT_FOUND");
      }
      return HttpResponse.json({
        data: { lotteryShiftInfo: { item: sampleShiftInfo(shift) } },
      });
    }),
    api.mutation("ReassignLotteryShiftEntry", ({ variables }) => {
      const { input } = variables as ReassignLotteryShiftEntryMutationVariables;
      inputs.reassign.push(input);
      const shift = shiftById(input.shiftId);
      if (shift === null) {
        return graphqlError("NOT_FOUND");
      }
      shift.unmatchedEntry = input.temporaryCover;
      return HttpResponse.json({
        data: { reassignLotteryShiftEntry: { item: sampleShiftInfo(shift) } },
      });
    }),
    api.mutation("DepositLotteryShiftCash", ({ variables }) => {
      const { input } = variables as DepositLotteryShiftCashMutationVariables;
      inputs.deposit.push(input);
      const shift = shiftById(input.shiftId);
      if (shift === null) {
        return graphqlError("NOT_FOUND");
      }
      if (input.amount > shift.expectedCash) {
        return validation("AMOUNT_EXCEEDS_DRAWER", ["amount"]);
      }
      shift.expectedCash -= input.amount;
      state.vaultExpected += input.amount;
      return HttpResponse.json({
        data: { depositLotteryShiftCash: shiftPayload(shift.id, true) },
      });
    }),
    api.mutation("WithdrawLotteryShiftCash", ({ variables }) => {
      const { input } = variables as WithdrawLotteryShiftCashMutationVariables;
      inputs.withdraw.push(input);
      const shift = shiftById(input.shiftId);
      if (shift === null) {
        return graphqlError("NOT_FOUND");
      }
      if (input.amount > state.vaultExpected) {
        return validation("AMOUNT_EXCEEDS_VAULT", ["amount"]);
      }
      shift.expectedCash += input.amount;
      state.vaultExpected -= input.amount;
      return HttpResponse.json({
        data: { withdrawLotteryShiftCash: shiftPayload(shift.id, true) },
      });
    }),
    api.query("LotteryCustomerAdvanceAccountOptions", () =>
      HttpResponse.json({
        data: {
          lotteryCustomerAdvanceAccountOptions: customers.map((row) => ({
            __typename: "LotteryCustomerAdvanceAccountOption",
            ...row,
          })),
        },
      }),
    ),
    api.mutation("CollectLotteryCustomerAdvance", ({ variables }) => {
      const { input } =
        variables as CollectLotteryCustomerAdvanceMutationVariables;
      inputs.customerCollect.push(input);
      const shift = shiftById(input.shiftId);
      const customer = customers.find((row) => row.id === input.accountId);
      if (shift === null || customer === undefined) {
        return graphqlError("NOT_FOUND");
      }
      shift.expectedCash += input.amount;
      customer.balance -= input.amount;
      return HttpResponse.json({
        data: { collectLotteryCustomerAdvance: shiftPayload(shift.id, true) },
      });
    }),
    api.mutation("PayLotteryCustomer", ({ variables }) => {
      const { input } =
        variables as CollectLotteryCustomerAdvanceMutationVariables;
      inputs.customerPayout.push(input);
      const shift = shiftById(input.shiftId);
      const customer = customers.find((row) => row.id === input.accountId);
      if (shift === null || customer === undefined) {
        return graphqlError("NOT_FOUND");
      }
      if (input.amount > Math.max(0, -customer.balance)) {
        return validation("CUSTOMER_PAYOUT_EXCEEDS_PAYABLE", ["amount"]);
      }
      if (input.amount > shift.expectedCash) {
        return validation("AMOUNT_EXCEEDS_DRAWER", ["amount"]);
      }
      shift.expectedCash -= input.amount;
      customer.balance += input.amount;
      return HttpResponse.json({
        data: { payLotteryCustomer: shiftPayload(shift.id, true) },
      });
    }),
  ];
  return { handlers, inputs, state };
};
