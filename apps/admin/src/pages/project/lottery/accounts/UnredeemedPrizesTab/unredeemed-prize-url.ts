import { z } from "zod";

import { ACCOUNTS_TABS } from "@repo/domain/project/lottery-accounts";

import { serializeUrlState } from "@/lib/base/url-state";

/** 銀未兌分頁的狀態篩選(`prizes`;空字串 = 全部)。 */
export const prizesFilterSchema = z
  .object({ status: z.string().default("") })
  .default({ status: "" });

/** 打開詳情的那一筆(`prize`;空字串 = 沒開)。 */
export const prizeSchema = z.string().default("");

/** 登記視窗的帶入值(`register`):分店、刮刮樂編號、中獎金額;全空 = 沒有帶入。 */
export const registerPrefillSchema = z
  .object({
    org: z.string().default(""),
    code: z.string().default(""),
    prize: z.string().default(""),
  })
  .default({ org: "", code: "", prize: "" });

export type RegisterPrefill = z.infer<typeof registerPrefillSchema>;

export const EMPTY_REGISTER_PREFILL: RegisterPrefill = {
  org: "",
  code: "",
  prize: "",
};

export const hasRegisterPrefill = (prefill: RegisterPrefill): boolean =>
  prefill.org !== "" || prefill.code !== "" || prefill.prize !== "";

/**
 * 店面兌獎超過 5,000 的 [登記銀未兌](B6):帳戶管理列表頁 + 銀未兌分頁 + 帶入值(打開登記視窗)。
 * `listRoute` 是帳戶管理列表頁的路由。
 */
export const registerUrlOf = (
  listRoute: string,
  prefill: RegisterPrefill,
): string => {
  const search = new URLSearchParams({
    tab: ACCOUNTS_TABS.unredeemedPrizes,
    register: serializeUrlState(prefill),
  });
  return `${listRoute}?${search.toString()}`;
};

/** 銀行帳戶交易的摘要(來源是銀未兌)→ 銀未兌分頁並打開那一筆。 */
export const prizeUrlOf = (listRoute: string, prizeId: string): string => {
  const search = new URLSearchParams({
    tab: ACCOUNTS_TABS.unredeemedPrizes,
    prize: serializeUrlState(prizeId),
  });
  return `${listRoute}?${search.toString()}`;
};
