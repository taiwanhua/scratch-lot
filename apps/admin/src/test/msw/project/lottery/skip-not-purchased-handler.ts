import { HttpResponse } from "msw";

import { INVENTORY_PERMISSIONS } from "@repo/domain/project/lottery";
import type { SkipLotteryNotPurchasedTicketsMutationVariables } from "@repo/graphql";

import { api } from "../../server";

export type SkipNotPurchasedInput =
  SkipLotteryNotPurchasedTicketsMutationVariables["input"];

/**
 * 改成跳號的假 api(2026-12 客戶回饋 M-4;`inventoryWorld` 的一部分):選的未進貨張 → 跳號。
 * 迄號往後加的張不在這裡補(畫面重查後才看得到;api 測試驗)。
 */
export const skipNotPurchasedHandler = ({
  inputs,
  forbidden,
  updateTickets,
}: {
  inputs: { skipNotPurchased: SkipNotPurchasedInput[] };
  /** 沒有這個權限 → 回 FORBIDDEN 的回應;有 → null */
  forbidden: (permission: string) => Response | null;
  updateTickets: (
    ticketIds: readonly string[],
    patch: (status: string) => string,
  ) => void;
}) =>
  api.mutation("SkipLotteryNotPurchasedTickets", ({ variables }) => {
    const { input } =
      variables as SkipLotteryNotPurchasedTicketsMutationVariables;
    const denied = forbidden(INVENTORY_PERMISSIONS.markSkipped);
    if (denied) return denied;
    inputs.skipNotPurchased.push(input);
    const ids = input.tickets.map((item) => item.ticketId);
    updateTickets(ids, () => "skipped");
    return HttpResponse.json({
      data: {
        skipLotteryNotPurchasedTickets: {
          __typename: "LotteryInventoryActionPayload",
          count: ids.length,
        },
      },
    });
  });
