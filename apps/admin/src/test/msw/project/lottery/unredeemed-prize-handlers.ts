import { HttpResponse } from "msw";

import {
  ACCOUNTS_PERMISSIONS as PERMISSIONS,
  unredeemedPrizeAmountsOf,
} from "@repo/domain/project/lottery-accounts";
import type {
  ClaimLotteryUnredeemedPrizeMutationVariables,
  LotteryUnredeemedPrizeFieldsFragment,
  LotteryUnredeemedPrizeQueryVariables,
  LotteryUnredeemedPrizesQueryVariables,
  RecordLotteryUnredeemedPrizeMutationVariables,
  ReverseLotteryUnredeemedPrizeMutationVariables,
} from "@repo/graphql";

import { graphqlError } from "../../auth-handlers";
import { api, type server } from "../../server";
import { masterDataOrgs } from "./master-data-fixtures";

type Prize = LotteryUnredeemedPrizeFieldsFragment;

const ACCOUNT = {
  __typename: "LotteryUnredeemedPrizeAccount" as const,
  id: "acc-1",
  label: "台灣銀行 末 34521",
};

/** 銀未兌夾具(稅額照 B5 由中獎金額算)。 */
export const unredeemedPrize = (
  overrides: Partial<Prize> & Pick<Prize, "id">,
): Prize => {
  const prizeAmount = overrides.prizeAmount ?? 10_000;
  const system = unredeemedPrizeAmountsOf(prizeAmount);
  return {
    __typename: "LotteryUnredeemedPrize",
    org: { __typename: "LotteryAccountsRef", ...masterDataOrgs.storeA },
    occurredAt: "2026-11-20T16:00:00.000Z",
    prizeAmount,
    incomeTax: system.incomeTax,
    stampTax: system.stampTax,
    payoutAmount: system.payout,
    systemIncomeTax: system.incomeTax,
    systemStampTax: system.stampTax,
    systemPayoutAmount: system.payout,
    ticketLabel: "5164-0565270-012",
    isOwnStore: true,
    debitAccount: ACCOUNT,
    debitAmount: system.payout,
    debitTransactionId: "tx-debit-1",
    status: "unclaimed",
    claimedAt: null,
    claimAmount: null,
    claimAccount: null,
    claimTransactionId: null,
    reversedAt: null,
    reverseReason: null,
    note: null,
    createdBy: { __typename: "LotteryAccountsRef", id: "u-1", name: "王店長" },
    createdAt: "2026-11-21T02:00:00.000Z",
    abilities: {
      __typename: "LotteryUnredeemedPrizeAbilities",
      canClaim: false,
      canReverse: false,
    },
    ...overrides,
  };
};

/** 預設場景:未領獎一筆(10,000;稅 2,000 + 40)、已領獎一筆(8,000)。 */
export const sampleUnredeemedPrizes = (): Prize[] => [
  unredeemedPrize({ id: "up-1" }),
  unredeemedPrize({
    id: "up-2",
    prizeAmount: 8000,
    incomeTax: 1600,
    stampTax: 32,
    payoutAmount: 6368,
    debitAmount: 6368,
    ticketLabel: "5164-0565270-013",
    // 別家店賣出的張(列表標「外店」)
    isOwnStore: false,
    status: "claimed",
    claimedAt: "2026-11-25T16:00:00.000Z",
    claimAmount: 6368,
    claimAccount: ACCOUNT,
    claimTransactionId: "tx-claim-2",
  }),
];

export interface UnredeemedPrizeWorldOptions {
  prizes?: Prize[];
  permissions: readonly string[];
  /** 已被兌過 / 登記過的刮刮樂編號(登記時 → `TICKET_ALREADY_REDEEMED`) */
  lockedCodes?: readonly string[];
}

/**
 * 銀未兌的假 api(規則照 `docs/modules/project/accounts.md`「銀未兌」):`abilities` 依狀態與權限;
 * 登記帶的稅額 / 給客戶金額照存,系統值由中獎金額算;已鎖的編號擋下;[已領獎] 改狀態;沖正只限未領獎。
 */
export const unredeemedPrizeWorld = ({
  prizes = sampleUnredeemedPrizes(),
  permissions,
  lockedCodes = ["5164-0565270-099"],
}: UnredeemedPrizeWorldOptions) => {
  const has = (key: string) => permissions.includes(key);
  let state = prizes;
  const inputs = {
    record: [] as RecordLotteryUnredeemedPrizeMutationVariables["input"][],
    claim: [] as ClaimLotteryUnredeemedPrizeMutationVariables["input"][],
    reverse: [] as ReverseLotteryUnredeemedPrizeMutationVariables["input"][],
  };
  const withAbilities = (row: Prize): Prize => ({
    ...row,
    abilities: {
      __typename: "LotteryUnredeemedPrizeAbilities",
      canClaim:
        row.status === "unclaimed" && has(PERMISSIONS.recordUnredeemedPrize),
      canReverse:
        row.status === "unclaimed" && has(PERMISSIONS.reverseUnredeemedPrize),
    },
  });
  /** 換掉那一筆,回帶 `abilities` 的新值。 */
  const save = (next: Prize): Prize => {
    state = state.map((row) => (row.id === next.id ? next : row));
    return withAbilities(next);
  };

  const handlers: Parameters<typeof server.use> = [
    api.query("LotteryUnredeemedPrizes", ({ variables }) => {
      if (!has(PERMISSIONS.viewUnredeemedPrizes)) {
        return graphqlError("FORBIDDEN");
      }
      const { input } = variables as LotteryUnredeemedPrizesQueryVariables;
      const items = state.filter(
        (row) => input.status == null || row.status === input.status,
      );
      const unclaimed = state.filter((row) => row.status === "unclaimed");
      return HttpResponse.json({
        data: {
          lotteryUnredeemedPrizes: {
            items: items.map((row) => withAbilities(row)),
            totalCount: items.length,
            unclaimedCount: unclaimed.length,
            unclaimedPayout: unclaimed.reduce(
              (sum, row) => sum + row.payoutAmount,
              0,
            ),
          },
        },
      });
    }),
    api.query("LotteryUnredeemedPrize", ({ variables }) => {
      const { id } = variables as LotteryUnredeemedPrizeQueryVariables;
      const item = state.find((row) => row.id === id);
      return item === undefined
        ? graphqlError("NOT_FOUND")
        : HttpResponse.json({
            data: {
              lotteryUnredeemedPrize: {
                item: withAbilities(item),
                photoUrl: `https://bucket.test/${id}.jpg`,
              },
            },
          });
    }),
    api.query("LotteryUnredeemedPrizeAccounts", () =>
      HttpResponse.json({
        data: { lotteryUnredeemedPrizeAccounts: [ACCOUNT] },
      }),
    ),
    api.mutation("RecordLotteryUnredeemedPrize", ({ variables }) => {
      const { input } =
        variables as RecordLotteryUnredeemedPrizeMutationVariables;
      inputs.record.push(input);
      if (input.ticketCode != null && lockedCodes.includes(input.ticketCode)) {
        return graphqlError("VALIDATION_FAILED", "TICKET_ALREADY_REDEEMED", {
          reason: "TICKET_ALREADY_REDEEMED",
          fields: ["ticketCode"],
        });
      }
      const system = unredeemedPrizeAmountsOf(input.prizeAmount);
      const item = unredeemedPrize({
        id: `up-new-${String(state.length)}`,
        occurredAt: input.occurredAt,
        prizeAmount: input.prizeAmount,
        incomeTax: input.incomeTax ?? system.incomeTax,
        stampTax: input.stampTax ?? system.stampTax,
        payoutAmount: input.payoutAmount ?? system.payout,
        ticketLabel: input.ticketCode ?? null,
        isOwnStore: input.ticketCode == null ? null : true,
        debitAccount: input.debitAccountId == null ? null : ACCOUNT,
        debitAmount:
          input.debitAccountId == null
            ? null
            : (input.debitAmount ?? input.payoutAmount ?? system.payout),
        debitTransactionId: input.debitAccountId == null ? null : "tx-new",
        note: input.note ?? null,
      });
      state = [item, ...state];
      return HttpResponse.json({
        data: { recordLotteryUnredeemedPrize: withAbilities(item) },
      });
    }),
    api.mutation("ClaimLotteryUnredeemedPrize", ({ variables }) => {
      const { input } =
        variables as ClaimLotteryUnredeemedPrizeMutationVariables;
      inputs.claim.push(input);
      const row = state.find((item) => item.id === input.id);
      if (row === undefined) {
        return graphqlError("NOT_FOUND");
      }
      const claimed = save({
        ...row,
        status: "claimed",
        claimedAt: input.claimedAt,
        claimAmount: input.amount,
        claimAccount: ACCOUNT,
        claimTransactionId: "tx-claim-new",
      });
      return HttpResponse.json({
        data: { claimLotteryUnredeemedPrize: claimed },
      });
    }),
    api.mutation("ReverseLotteryUnredeemedPrize", ({ variables }) => {
      const { input } =
        variables as ReverseLotteryUnredeemedPrizeMutationVariables;
      inputs.reverse.push(input);
      const row = state.find((item) => item.id === input.id);
      if (row === undefined) {
        return graphqlError("NOT_FOUND");
      }
      if (row.status !== "unclaimed") {
        return graphqlError(
          "VALIDATION_FAILED",
          "UNREDEEMED_PRIZE_NOT_UNCLAIMED",
          { reason: "UNREDEEMED_PRIZE_NOT_UNCLAIMED" },
        );
      }
      const reversed = save({
        ...row,
        status: "reversed",
        reversedAt: "2026-11-30T02:00:00.000Z",
        reverseReason: input.reason,
      });
      return HttpResponse.json({
        data: { reverseLotteryUnredeemedPrize: reversed },
      });
    }),
  ];
  return { handlers, inputs };
};
