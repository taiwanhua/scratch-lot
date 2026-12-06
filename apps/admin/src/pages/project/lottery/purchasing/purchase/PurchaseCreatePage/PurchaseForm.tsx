import { type ReactNode, useMemo, useState } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE, type StoredValues } from "@repo/domain/form";
import {
  PURCHASE_PAYMENT_SOURCE,
  displayBookNo,
  purchaseRedemptionTotalsOf,
} from "@repo/domain/project/lottery";
import { useLotteryPurchaseOptionsQuery } from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { FormActions } from "@/components/base/FormActions/FormActions";
import { AllocationWarnings } from "@/components/project/lottery/AllocationWarnings/AllocationWarnings";
import type { AllocationWarningItem } from "@/components/project/lottery/AllocationWarnings/allocation-warnings";
import { BookGroupList } from "@/components/project/lottery/BookGroupList/BookGroupList";
import { BookScanBar } from "@/components/project/lottery/BookScanBar/BookScanBar";
import { useAdminErrorText } from "@/hooks/base/useAdminErrorText";
import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import type { FormError } from "@/lib/base/form-engine/form-errors";
import {
  localDayInstantOf,
  localDayTextOf,
} from "@/lib/base/form-engine/local-day";

import { LineErrorAlerts } from "../../shared/LineErrorAlerts";
import { PURCHASE_FIELD_KEYS } from "../purchase-keys";
import {
  type PurchaseHeaderDraft,
  PurchaseHeaderFields,
} from "./PurchaseHeaderFields";
import { PurchaseRedemptions } from "./PurchaseRedemptions";
import { PurchaseTotals } from "./PurchaseTotals";
import {
  type PickedRedemption,
  type PurchaseFormState,
  type PurchaseGame,
  defaultAccountOf,
  groupBooks,
  purchaseTotalOf,
  purchaseValuesOf,
  requisitionProgressOf,
  storedOnlyForLocked,
  toggleRedemption,
} from "./purchase-form";
import { wholeRowsOf } from "./purchase-scattered";
import { usePurchaseBookList } from "./usePurchaseBookList";
import { usePurchaseBooks } from "./usePurchaseBooks";
import { usePurchaseScattered } from "./usePurchaseScattered";

/** 掃描用途(B10;新增 / 編輯頁刷條碼加一本)。 */
export const PURCHASE_CREATE_SCAN_PURPOSE = "purchase-create";

export interface PurchaseFormProps {
  /** `create` 新增頁;`edit` 編輯頁(草稿 / 被退回) */
  mode: "create" | "edit";
  /** 編輯中的那一筆(叫貨單 / 兌獎紀錄的選項另含它已引用的);新增 = null */
  submissionId: string | null;
  title: string;
  /** 帶入的內容(新增頁 = 預設值與網址帶入) */
  initial: PurchaseFormState;
  /** 鎖住的列(已點收;編輯頁) */
  lockedRowIds: ReadonlySet<string>;
  /** 點收區塊讀到的遊戲(鎖住的列的遊戲若已停售,用它補,列才不會消失) */
  extraGames: readonly PurchaseGame[];
  /** 標題下的提示(例 被退回的說明) */
  notice?: ReactNode;
  canSaveDraft: boolean;
  isPending: boolean;
  error: FormError | null;
  onSaveDraft: (values: StoredValues) => void;
  onSubmit: (values: StoredValues) => void;
  onCancel: () => void;
}

/**
 * 進貨單的新增 / 編輯畫面(專案規格 8.2;Figma PU-05 電腦 127:2224、平板 127:26493、手機 127:26791):
 * 單頭 → 明細(`BookGroupList`:依遊戲分組;從叫貨單帶入時「叫貨 5,已刷 4」;批購金額率逐本 / 整組改,改過的列標色;
 * 刷條碼列 `BookScanBar` 一直顯示「正面條碼的遊戲」)→ 兌獎 → 合計 → [存草稿] [送出]。
 * 編輯頁(草稿 / 被退回)帶入原內容:已點收的列鎖住(不能刪、不能改率)並標「已點收」,組標題加「已點收 X / N」;
 * 沒點收的列照新增頁可改可刪、可再刷新的本。有已點收的本時進貨分店也鎖住(換分店會清掉明細)。
 */
export const PurchaseForm = ({
  mode,
  submissionId,
  title,
  initial,
  lockedRowIds,
  extraGames,
  notice,
  canSaveDraft,
  isPending,
  error,
  onSaveDraft,
  onSubmit,
  onCancel,
}: PurchaseFormProps) => {
  const t = useTranslations("admin.lotteryPurchasing.purchase.create");
  const tEdit = useTranslations("admin.lotteryPurchasing.purchase.edit");
  const errorText = useAdminErrorText("admin.formEngine.errors");
  const { session } = useSession();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const [header, setHeader] = useState<PurchaseHeaderDraft>(() => ({
    ...initial.header,
    purchaseDay: localDayTextOf(initial.header.purchaseDate, timezone),
  }));
  const branchId = header.branchId;
  // 張數 / 整本金額照存值只給鎖住的列(已點收);其他列照遊戲現在的值
  const [initialBooks] = useState(() =>
    storedOnlyForLocked(initial.books, lockedRowIds),
  );
  const purchaseBooks = usePurchaseBooks(initialBooks, lockedRowIds);
  const { books } = purchaseBooks;
  const [fallbackGameId, setFallbackGameId] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [redemptions, setRedemptions] = useState<PickedRedemption[]>(
    initial.redemptions,
  );

  const options = useLotteryPurchaseOptionsQuery(
    session.client,
    { orgId: branchId, submissionId },
    { enabled: branchId !== "" },
  );
  const data = options.data?.lotteryPurchaseOptions ?? null;
  const games = useMemo(() => data?.games ?? [], [data]);
  const accountId = header.accountId ?? defaultAccountOf(data?.accounts ?? []);
  const requisitionNo = header.requisitionNo;
  const requisition =
    data?.requisitions.find((item) => item.serialNo === requisitionNo) ?? null;
  const requested = useMemo(
    () =>
      requisition === null
        ? null
        : new Map(requisition.lines.map((line) => [line.gameId, line.books])),
    [requisition],
  );
  const groups = groupBooks(books, games, requested, extraGames);
  const total = purchaseTotalOf(groups);
  const progress = requisitionProgressOf(groups);
  const totals = purchaseRedemptionTotalsOf(
    total,
    redemptions.reduce((sum, item) => sum + item.prizeAmount, 0),
  );
  const hasLocked = books.some((book) => lockedRowIds.has(book.rowId));
  const scattered = usePurchaseScattered({
    allowed: data?.scatteredAllowed ?? false,
    branchId,
    submissionId,
    dealerId: header.dealerId,
    books,
    displayBookNo,
    onKeepSingle: purchaseBooks.keepSingle,
    disabled: branchId === "",
  });
  // 超過進貨分店的預計要給本數只警告(規格 7.6)
  const allocationOf = new Map(
    (data?.allocations ?? []).map((item) => [item.gameId, item]),
  );
  const allocationItems: AllocationWarningItem[] = groups.flatMap((group) => {
    const allocation = allocationOf.get(group.game.id);
    // 預計要給的是本:只算整本列
    const wholeBooks = wholeRowsOf(group.rows).length;
    return allocation === undefined || wholeBooks === 0
      ? []
      : [
          {
            key: group.game.id,
            label: `${group.game.gameCode} ${group.game.name}`,
            plannedBooks: allocation.plannedBooks ?? null,
            givenBooks: allocation.givenBooks,
            inTransitBooks: allocation.inTransitBooks,
            books: wholeBooks,
          },
        ];
  });

  const scan = (raw: string): boolean => {
    if (branchId === "") {
      return false;
    }
    const result = purchaseBooks.add(
      raw,
      games,
      fallbackGameId,
      scattered.mode,
    );
    if (result.kind === "added" || result.kind === "waiting") {
      setScanError(null);
      return true;
    }
    setScanError(
      t(`scanErrors.${result.kind}`, {
        gameCode: result.kind === "unknown_game" ? result.gameCode : "",
        bookNo:
          result.kind === "duplicate" || result.kind === "overlap"
            ? result.bookNo
            : "",
      }),
    );
    return false;
  };

  const { listGroups, labels } = usePurchaseBookList({
    groups,
    lockedRowIds,
    errorOf: scattered.errorOf,
    groupRates: purchaseBooks.groupRates,
    onGroupRate: purchaseBooks.setGroupRate,
    branchId,
  });

  const valuesOf = () =>
    purchaseValuesOf(
      {
        branchId,
        requisitionNo: requisition === null ? null : requisitionNo,
        dealerId: header.dealerId,
        selfPurchase: header.selfPurchase,
        trusteeId: header.trusteeId,
        purchaseDate: localDayInstantOf(header.purchaseDay, timezone),
        // 這張單的版次沒有扣款來源欄(r6 以前)→ 一律銀行帳戶
        paymentSource:
          data?.vaultPaymentAllowed === true
            ? header.paymentSource
            : PURCHASE_PAYMENT_SOURCE.bank,
        accountId,
        note: header.note,
      },
      groups,
      redemptions,
      initial.keptLines,
    );

  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
      <Box sx={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        <Stack spacing={2}>
          <Stack
            direction={{ xs: "column", sm: "row" }}
            spacing={1}
            sx={{ alignItems: { sm: "baseline" } }}
          >
            <Typography variant="h6" component="h1">
              {title}
            </Typography>
            {progress !== null && requisitionNo !== null && (
              <Typography variant="body2" color="textSecondary">
                {t("fromRequisition", {
                  serialNo: requisitionNo,
                  requested: progress.requested,
                  scanned: progress.scanned,
                })}
              </Typography>
            )}
          </Stack>
          {notice}
          <PurchaseHeaderFields
            value={{ ...header, accountId }}
            options={data}
            error={error}
            isReceivedLocked={hasLocked}
            onChange={(patch) => {
              setHeader((current) => ({ ...current, ...patch }));
            }}
            onBranchChange={(next) => {
              setHeader((current) => ({
                ...current,
                branchId: next,
                requisitionNo: null,
                accountId: null,
              }));
              purchaseBooks.reset();
              setRedemptions([]);
            }}
          />
          <BookGroupList
            mode={mode}
            title={t("lines")}
            groups={branchId === "" ? [] : listGroups}
            labels={labels}
            scanBar={
              <BookScanBar
                purpose={PURCHASE_CREATE_SCAN_PURPOSE}
                label={t("scan")}
                disabled={branchId === ""}
                onScan={scan}
                leading={scattered.modeField}
                gamePicker={{
                  label: t("fallbackGame"),
                  noneLabel: t("fallbackGameNone"),
                  options: games.map((game) => ({
                    value: game.id,
                    label: `${game.gameCode} ${game.name}`,
                  })),
                  value: fallbackGameId,
                  onChange: setFallbackGameId,
                }}
                message={
                  scanError === null
                    ? scattered.waitingMessage
                    : { severity: "warning", text: scanError }
                }
              />
            }
            notice={
              <>
                {hasLocked && (
                  <Alert severity="info">{tEdit("lockedHint")}</Alert>
                )}
                {initial.keptLines.length > 0 && (
                  <Alert severity="warning">
                    {tEdit("keptLines", { count: initial.keptLines.length })}
                  </Alert>
                )}
                <AllocationWarnings items={allocationItems} />
                <LineErrorAlerts
                  error={error}
                  fieldKey={PURCHASE_FIELD_KEYS.lines}
                />
                {scattered.footer}
              </>
            }
            onRate={purchaseBooks.setRate}
            onRemove={purchaseBooks.remove}
          />
          <PurchaseRedemptions
            branchId={branchId}
            submissionId={submissionId}
            error={error}
            pickedIds={new Set(redemptions.map((item) => item.id))}
            onToggle={(row) => {
              setRedemptions((current) =>
                toggleRedemption(
                  current,
                  {
                    id: row.id,
                    label: row.ticketLabel,
                    prizeAmount: row.prizeAmount,
                  },
                  () => crypto.randomUUID(),
                ),
              );
            }}
          />
          <PurchaseTotals
            purchaseTotal={total}
            totals={totals}
            pickedCount={redemptions.length}
          />
          {error !== null && <Alert severity="error">{errorText(error)}</Alert>}
        </Stack>
      </Box>
      <FormActions
        cancel={{ label: t("cancel"), onClick: onCancel }}
        {...(canSaveDraft && {
          draft: {
            label: t("saveDraft"),
            // 有零散列在等另一端:先刷另一端或按 [只要這一張]
            disabled:
              isPending ||
              branchId === "" ||
              data === null ||
              scattered.hasWaiting,
            onClick: () => {
              onSaveDraft(valuesOf());
            },
          },
        })}
        submit={{
          label: t("submit"),
          // 選項讀到之前不能存:叫貨單要在選項裡找得到才寫入,太早按會把引用存成空的
          disabled:
            isPending ||
            branchId === "" ||
            data === null ||
            books.length === 0 ||
            scattered.hasWaiting ||
            scattered.blocksSubmit,
          onClick: () => {
            onSubmit(valuesOf());
          },
        }}
      />
    </Stack>
  );
};
