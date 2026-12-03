import { useTranslations } from "use-intl";

import { PURCHASE_MODE, formatTicketNo } from "@repo/domain/project/lottery";

import type {
  BookListGroup,
  BookListLabels,
} from "@/components/project/lottery/BookGroupList/BookGroupList";
import { useBookProgressLabel } from "@/components/project/lottery/BookGroupList/useBookProgressLabel";

import { formatMoney } from "../purchase-keys";
import type { BookGroup, BookRow, GroupRates } from "./purchase-form";
import {
  scatteredTicketsOf,
  segmentTextOf,
  wholeRowsOf,
} from "./purchase-scattered";

interface BookListScope {
  groups: readonly BookGroup[];
  /** 鎖住的列(已點收;編輯頁) */
  lockedRowIds: ReadonlySet<string>;
  /** 列上的問題紅字(零散列不能進) */
  errorOf: (rowId: string) => string | undefined;
  groupRates: GroupRates;
  onGroupRate: (gameId: string, rate: number) => void;
  branchId: string;
}

/**
 * 進貨單新增 / 編輯頁的明細(`BookGroupList` 的組與文字):依遊戲分組、組標題(有零散列時「X 本 + 零散 Y 張」)、
 * 每一列(零散列標「零散」、張號欄 = 區段或「等另一端」)、整組率。
 */
export const usePurchaseBookList = (scope: BookListScope) => {
  const t = useTranslations("admin.lotteryPurchasing.purchase.create");
  const tReceive = useTranslations("admin.lotteryPurchasing.receive");
  const tScattered = useTranslations(
    "admin.lotteryPurchasing.purchase.create.scattered",
  );
  const progressLabel = useBookProgressLabel();
  const hasScattered = scope.groups.some(
    (group) => wholeRowsOf(group.rows).length < group.rows.length,
  );
  const ticketTextOf = (row: BookRow): string => {
    if (row.mode !== PURCHASE_MODE.scattered) {
      return formatTicketNo(row.lastTicketNo);
    }
    return row.pendingEnd === undefined
      ? segmentTextOf(row)
      : tScattered("waitingRow", { ticketNo: formatTicketNo(row.pendingEnd) });
  };

  const listGroups: BookListGroup[] = scope.groups.map((group) => {
    const scatteredTickets = scatteredTicketsOf(group.rows);
    const wholeBooks = wholeRowsOf(group.rows).length;
    return {
      key: group.game.id,
      title: t(
        group.rows.length > wholeBooks ? "groupTitleScattered" : "groupTitle",
        {
          code: group.game.gameCode,
          name: group.game.name,
          price: group.game.unitPrice,
          books: wholeBooks,
          tickets: scatteredTickets,
          subtotal: formatMoney(group.subtotal),
        },
      ),
      requestedBooks: group.requestedBooks,
      rows: group.rows.map((row) => {
        const isLocked = scope.lockedRowIds.has(row.rowId);
        const isScattered = row.mode === PURCHASE_MODE.scattered;
        const error = scope.errorOf(row.rowId);
        return {
          rowId: row.rowId,
          bookNo: row.displayBookNo,
          ...(isScattered && { detail: tScattered("detail") }),
          ...(error !== undefined && { error }),
          ticketText: ticketTextOf(row),
          tickets: row.tickets,
          bookPrice: row.bookPrice,
          rate: row.rate,
          amount: row.amount,
          isRateEdited: row.isRateEdited,
          isLocked,
          status: isLocked ? "received" : null,
        };
      }),
      groupRate: {
        value: scope.groupRates.get(group.game.id) ?? group.game.defaultRate,
        label: t("groupRateOf", { code: group.game.gameCode }),
        onChange: (rate: number) => {
          scope.onGroupRate(group.game.id, rate);
        },
      },
    };
  });
  const labels: BookListLabels = {
    columns: {
      bookNo: t("columns.bookNo"),
      ticket: hasScattered
        ? t("columns.ticketOrSegment")
        : t("columns.lastTicketNo"),
      tickets: t("columns.tickets"),
      bookPrice: hasScattered
        ? t("columns.faceAmount")
        : t("columns.bookPrice"),
      rate: t("columns.rate"),
      amount: t("columns.amount"),
      status: tReceive("columns.status"),
    },
    status: {
      received: tReceive("received"),
      notReceived: tReceive("notReceived"),
      inTransit: tReceive("inTransit"),
      partial: tReceive("partial"),
    },
    remove: t("remove"),
    rateOf: (row) => t("rateOf", { bookNo: row.bookNo }),
    groupRate: t("groupRate"),
    progress: progressLabel,
    cardFacts: (row) =>
      t("cardFacts", {
        lastTicketNo: row.ticketText,
        amount: formatMoney(row.amount),
      }),
    empty: scope.branchId === "" ? t("pickBranch") : t("empty"),
  };

  return { listGroups, labels };
};
