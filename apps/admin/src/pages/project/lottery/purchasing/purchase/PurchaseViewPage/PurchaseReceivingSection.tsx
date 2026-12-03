import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations } from "use-intl";

import { PURCHASE_MODE, formatTicketNo } from "@repo/domain/project/lottery";
import {
  type CompleteLotteryPurchaseReceivingMutation,
  type CompleteLotteryPurchaseReceivingMutationVariables,
  type FormSubmissionFieldsFragment,
  FormSubmissionStatus,
  useCompleteLotteryPurchaseReceivingMutation,
  useLotteryPurchaseReceivingQuery,
  useNotifyLotteryPurchaseWrongStoreMutation,
  useReceiveLotteryPurchaseBookMutation,
} from "@repo/graphql";

import { receiptLinksOf } from "@/components/project/lottery/ReceiptPrint/useReceiptLinks";
import { useReceiptPrinter } from "@/components/project/lottery/ReceiptPrint/useReceiptPrinter";
import {
  type ReceiveBookGroup,
  ReceiveBooksPanel,
  type ReceiveScanOutcome,
} from "@/components/project/lottery/ReceiveBooksPanel/ReceiveBooksPanel";
import {
  useMutationFeedback,
  useSnackbar,
} from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import {
  purchaseReceivingInputOf,
  segmentDisplayOf,
} from "@/lib/project/lottery/receipts/purchase-receiving-receipt";

import { ScatteredProgress } from "./ScatteredProgress";
import { WrongStoreDialog } from "./WrongStoreDialog";
import { receiveAmountOf, receiveAmountTextOf } from "./receive-amount";
import { type WrongStoreInfo, receiveErrorOf } from "./receive-error";
import { usePurchaseReceiving } from "./usePurchaseReceiving";

/** 本號的顯示(7 位存值去掉開頭的 0)。 */
const displayBookNoOf = (bookNo: string): string =>
  bookNo.startsWith("0") ? bookNo.slice(1) : bookNo;

export interface PurchaseReceivingSectionProps {
  submission: FormSubmissionFieldsFragment;
}

/**
 * 進貨單的點收區塊(專案規格 8.2;檢視頁與申請中心詳情頁共用):店長(點收任務在自己手上,api 回的
 * `canReceive`)逐本刷條碼;「這一次」= 上次 [完成這次點收](或打開這頁)之後點收的本。
 *
 * - [完成這次點收] 結束這一次,寫入成功後自動印進貨點收單兩張(店鋪留存、送貨人留存;規格第 12 章;列印失敗只記 log)
 * - 送錯分店:擋下、不入庫,彈窗提示;[知道了] 不記錄,[通知總部更正] 通知那張單的建立者
 * - 點收結果換上 api 回的點收區塊(`lotteryPurchaseReceiving` 的快取),同頁的提示、列印跟著變
 * - 零散列(2026-12 客戶回饋 P13;Figma PU-06-2)刷頭尾兩張:只刷一端 → 記住這個碼、提示「等另一端」,
 *   之後每次刷都帶著它(`pairCode`),刷到另一端就點收這段
 */
export const PurchaseReceivingSection = ({
  submission,
}: PurchaseReceivingSectionProps) => {
  const tReceive = useTranslations("admin.lotteryPurchasing.receive");
  const tScattered = useTranslations(
    "admin.lotteryPurchasing.receive.scattered",
  );
  const showSnackbar = useSnackbar();
  const queryClient = useQueryClient();
  const { session } = useSession();
  const id = submission.id;
  const data = usePurchaseReceiving(id);
  const [thisTime, setThisTime] = useState<ReadonlySet<string>>(new Set());
  // 零散列只刷了一端:那個碼與它的列(刷到另一端點收後清掉)
  const [pairEnd, setPairEnd] = useState<{
    code: string;
    rowId: string;
  } | null>(null);
  const [wrongStore, setWrongStore] = useState<{
    code: string;
    info: WrongStoreInfo;
  } | null>(null);

  const receive = useReceiveLotteryPurchaseBookMutation(session.client);
  const printer = useReceiptPrinter();
  const notify = useNotifyLotteryPurchaseWrongStoreMutation(session.client);
  const allRows = (data?.groups ?? []).flatMap((group) => group.rows);
  // 有零散段時「N 本 + M 段」;只有整本 → null(照舊「N 本」)
  const amountTextOf = (rowIds: Iterable<string>): string | null => {
    const text = receiveAmountTextOf(receiveAmountOf(rowIds, allRows));
    if (text === null) {
      return null;
    }
    const { key, ...params } = text;
    return tScattered(key, params);
  };
  const receivingKey = useLotteryPurchaseReceivingQuery.getKey({
    submissionId: id,
  });
  const complete = useCompleteLotteryPurchaseReceivingMutation(
    session.client,
    useMutationFeedback<
      CompleteLotteryPurchaseReceivingMutation,
      CompleteLotteryPurchaseReceivingMutationVariables
    >({
      success: (_payload, variables) => {
        const amount = amountTextOf(variables.input.rowIds);
        return amount === null
          ? tReceive("completed", { count: variables.input.rowIds.length })
          : tScattered("completedAmount", { amount });
      },
      error: (error) => tReceive(`errors.${receiveErrorOf(error).reason}`),
      onSuccess: ({ completeLotteryPurchaseReceiving: result }) => {
        queryClient.setQueryData(receivingKey, {
          lotteryPurchaseReceiving: result.receiving,
        });
        setThisTime(new Set());
        const batch = result.batch ?? null;
        if (batch !== null) {
          // QR 連到進貨單檢視頁:路由和寫入同一次請求帶回(依模組樹,不依點收人自己的頁面權限;
          // 沒有路由 → 照印、不印 QR)
          void printer.printReceiptAfterCommit(
            "purchase-receiving",
            purchaseReceivingInputOf(
              submission,
              result.receiving,
              batch,
              receiptLinksOf(result.receiptLinks).purchaseViewUrl(id),
            ),
          );
        }
      },
    }),
  );

  const hasScattered = allRows.some(
    (row) => row.mode === PURCHASE_MODE.scattered,
  );
  const bookNoOfRow = (rowId: string): string =>
    displayBookNoOf(allRows.find((row) => row.rowId === rowId)?.bookNo ?? "");

  const onScan = async (
    code: string,
    gameId: string | null,
  ): Promise<ReceiveScanOutcome> => {
    try {
      const result = await receive.mutateAsync({
        input: { submissionId: id, code, gameId, pairCode: pairEnd?.code },
      });
      const { rowId } = result.receiveLotteryPurchaseBook;
      setThisTime((current) => new Set([...current, rowId]));
      if (pairEnd?.rowId === rowId) {
        setPairEnd(null);
      }
      queryClient.setQueryData(receivingKey, {
        lotteryPurchaseReceiving: result.receiveLotteryPurchaseBook.receiving,
      });
      return { kind: "received" };
    } catch (error) {
      const parsed = receiveErrorOf(error);
      if (parsed.scatteredEnd !== null) {
        const end = parsed.scatteredEnd;
        setPairEnd({ code, rowId: end.rowId });
        return {
          kind: "waiting",
          message: tScattered("waiting", {
            bookNo: bookNoOfRow(end.rowId),
            ticketNo: formatTicketNo(end.ticketNo),
            otherEnd: formatTicketNo(end.otherEnd),
          }),
        };
      }
      if (parsed.wrongStore !== null) {
        setWrongStore({ code, info: parsed.wrongStore });
        return { kind: "failed", message: null };
      }
      const message = tReceive(`errors.${parsed.reason}`);
      return parsed.gameIds.length > 0
        ? { kind: "ambiguous_game", gameIds: parsed.gameIds, message }
        : { kind: "failed", message };
    }
  };

  const groups: ReceiveBookGroup[] = (data?.groups ?? []).map((group) => ({
    key: group.gameId,
    title: tReceive("groupTitle", {
      code: group.gameCode,
      name: group.gameName,
      price: group.unitPrice,
    }),
    requestedBooks: group.requestedBooks ?? null,
    rows: group.rows.map((row) => ({
      rowId: row.rowId,
      bookNo: displayBookNoOf(row.bookNo),
      ...(row.mode === PURCHASE_MODE.scattered && {
        detail: tScattered("detail"),
      }),
      ticketText:
        row.mode === PURCHASE_MODE.scattered
          ? segmentDisplayOf(row.ticketNos ?? "")
          : formatTicketNo(row.lastTicketNo),
      tickets: row.tickets,
      bookPrice: row.bookPrice,
      rate: row.rate,
      amount: row.amount,
      status: row.received ? "received" : "notReceived",
    })),
  }));
  const gameLabelOf = (gameId: string): string => {
    const group = data?.groups.find((item) => item.gameId === gameId);
    return group === undefined ? gameId : `${group.gameCode} ${group.gameName}`;
  };
  const thisTimeAmount = amountTextOf(thisTime);
  const isSubmitted = submission.status !== FormSubmissionStatus.Draft;

  return (
    <>
      {data !== null && data.totalCount > 0 && isSubmitted && (
        <ReceiveBooksPanel
          groups={groups}
          canReceive={data.canReceive}
          onScan={onScan}
          gameLabelOf={gameLabelOf}
          thisTimeCount={thisTime.size}
          {...(thisTimeAmount !== null && {
            completeLabel: tScattered("completeAmount", {
              amount: thisTimeAmount,
            }),
          })}
          onComplete={() => {
            complete.mutate({
              input: { submissionId: id, rowIds: [...thisTime] },
            });
          }}
          isPending={receive.isPending}
          {...(hasScattered && {
            columnLabels: {
              ticket: tScattered("ticketColumn"),
              bookPrice: tScattered("amountColumn"),
            },
            notice: <ScatteredProgress receiving={data} />,
          })}
        />
      )}
      {printer.host}
      {wrongStore !== null && (
        <WrongStoreDialog
          info={wrongStore.info}
          isNotifying={notify.isPending}
          onClose={() => {
            setWrongStore(null);
          }}
          onNotify={() => {
            void notify
              .mutateAsync({
                input: { submissionId: id, code: wrongStore.code },
              })
              .then(() => {
                showSnackbar("success", tReceive("wrongStore.notified"));
                setWrongStore(null);
              })
              .catch(() => {
                showSnackbar("error", tReceive("errors.UNEXPECTED"));
              });
          }}
        />
      )}
    </>
  );
};
