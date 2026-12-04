import { type ReactNode, useState } from "react";
import { useTranslations } from "use-intl";

import {
  PURCHASE_MODE,
  type PurchaseMode,
  formatTicketNo,
} from "@repo/domain/project/lottery";
import {
  type LotteryPurchaseScatteredChecksQuery,
  useLotteryPurchaseScatteredChecksQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Button } from "@repo/ui/button";
import { SelectField } from "@repo/ui/select-field";

import { useSession } from "@/hooks/base/useSession";

import type { ScannedBook } from "./purchase-form";
import { waitingRowsOf } from "./purchase-scattered";

type ScatteredProblem =
  LotteryPurchaseScatteredChecksQuery["lotteryPurchaseScatteredChecks"][number];

interface ScatteredScope {
  /** 零散進貨開了沒(進貨單定義 r6 起才有「進貨方式」欄) */
  allowed: boolean;
  branchId: string;
  submissionId: string | null;
  dealerId: string | null;
  books: readonly ScannedBook[];
  /** 本號的顯示文字(例 `0001234-5`) */
  displayBookNo: (bookNo: string) => string;
  /** [只要這一張] */
  onKeepSingle: (rowId: string) => void;
  /** 刷的那一端還沒存得下時,這個欄位不能換(換了等的列不知道要怎麼接) */
  disabled: boolean;
}

/**
 * 進貨單新增 / 編輯頁的零散進貨(2026-12 客戶回饋 P8–P10;Figma PU-05-2、PU-05-3):
 *
 * - 刷條碼列前面的「進貨方式」選單(整本 / 零散);定義版次沒有這欄就不顯示(一律整本)
 * - 零散列只刷一端時的提示與 [只要這一張];有列在等另一端 → 不能存草稿 / 送出
 * - 加列後查零散列能不能進(整本已在系統、張號重疊、之前由別位甲類進貨):列上紅字、不能送出
 */
export const usePurchaseScattered = (scope: ScatteredScope) => {
  const t = useTranslations(
    "admin.lotteryPurchasing.purchase.create.scattered",
  );
  const { session } = useSession();
  const [mode, setMode] = useState<PurchaseMode>(PURCHASE_MODE.whole);
  const scatteredRows = scope.books.filter(
    (book) => book.mode === PURCHASE_MODE.scattered,
  );
  const waiting = waitingRowsOf(scope.books);
  const lastWaiting = waiting.at(-1);
  const lines = scatteredRows.map((book) => ({
    rowId: book.rowId,
    gameId: book.gameId,
    bookNo: book.bookNo,
    // 等另一端的列先查刷到的那一張
    ticketNos:
      book.pendingEnd === undefined
        ? (book.ticketNos ?? [])
        : [formatTicketNo(book.pendingEnd)],
  }));
  const checks = useLotteryPurchaseScatteredChecksQuery(
    session.client,
    {
      input: {
        orgId: scope.branchId,
        submissionId: scope.submissionId,
        dealerId: scope.dealerId,
        lines,
      },
    },
    { enabled: scope.branchId !== "" && lines.length > 0 },
  );
  const problems: readonly ScatteredProblem[] =
    lines.length === 0
      ? []
      : (checks.data?.lotteryPurchaseScatteredChecks ?? []);
  const bookNoOf = new Map(
    scatteredRows.map((book) => [book.rowId, scope.displayBookNo(book.bookNo)]),
  );
  const problemText = (problem: ScatteredProblem): string => {
    switch (problem.kind) {
      case "whole_exists": {
        return t("problems.whole_exists", {
          bookNo: bookNoOf.get(problem.rowId) ?? "",
          store: problem.storeName ?? "",
        });
      }
      case "overlap": {
        return t("problems.overlap", {
          ticketNos: problem.ticketNos.join("、"),
          documents:
            problem.serialNos.length === 0
              ? ""
              : `(${problem.serialNos.join("、")})`,
        });
      }
      default: {
        return t("problems.dealer_mismatch", {
          dealer: problem.dealerName ?? "",
        });
      }
    }
  };
  const errorOf = new Map(
    problems.map((problem) => [problem.rowId, problemText(problem)]),
  );
  const problemRows = new Set(problems.map((problem) => problem.rowId)).size;

  const modeField: ReactNode = scope.allowed ? (
    <SelectField<PurchaseMode>
      label={t("mode")}
      size="small"
      value={mode}
      disabled={scope.disabled}
      options={[
        { value: PURCHASE_MODE.whole, label: t("modes.whole") },
        { value: PURCHASE_MODE.scattered, label: t("modes.scattered") },
      ]}
      onChange={setMode}
      sx={{ minWidth: { sm: 180 } }}
    />
  ) : null;

  const footer: ReactNode = (
    <>
      {waiting.length > 0 && (
        <Alert severity="error">
          {t("waitingFooter", { count: waiting.length })}
        </Alert>
      )}
      {problemRows > 0 && (
        <Alert severity="error">
          {t("problemsFooter", { count: problemRows })}
        </Alert>
      )}
    </>
  );

  return {
    /** 刷條碼要用的進貨方式(沒開零散 = 一律整本) */
    mode: scope.allowed ? mode : PURCHASE_MODE.whole,
    modeField,
    /** 等另一端的提示(刷到一端後顯示;刷到另一端或按 [只要這一張] 就消失) */
    waitingMessage:
      lastWaiting?.pendingEnd === undefined
        ? null
        : {
            severity: "info" as const,
            text: t("waiting", {
              bookNo: scope.displayBookNo(lastWaiting.bookNo),
              ticketNo: formatTicketNo(lastWaiting.pendingEnd),
            }),
            action: (
              <Button
                size="small"
                color="inherit"
                onClick={() => {
                  scope.onKeepSingle(lastWaiting.rowId);
                }}
              >
                {t("keepSingle")}
              </Button>
            ),
          },
    /** 列上的問題紅字 */
    errorOf: (rowId: string): string | undefined => errorOf.get(rowId),
    /** 明細下方的紅字(等另一端、不能進的列) */
    footer,
    /** 有列在等另一端:不能存草稿 / 送出 */
    hasWaiting: waiting.length > 0,
    /** 有零散列不能進(或還在查):不能送出 */
    blocksSubmit:
      problemRows > 0 || (lines.length > 0 && checks.data === undefined),
  };
};
