import { useState } from "react";
import { useTranslations } from "use-intl";
import { z } from "zod";

import { displayBookKey } from "@repo/domain/project/lottery";
import {
  type LotteryInventoryBookDetailFieldsFragment,
  useLotteryInventoryBookQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Card } from "@repo/ui/card";
import { CircularProgress } from "@repo/ui/circular-progress";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import {
  OpeningFixDialog,
  type OpeningFixDialogProps,
} from "@/components/project/lottery/OpeningFixDialog/OpeningFixDialog";
import { RecoverTicketDialog } from "@/components/project/lottery/RecoverTicketDialog/RecoverTicketDialog";
import { TicketGrid } from "@/components/project/lottery/TicketGrid/TicketGrid";
import { useRouteTabItemLabel } from "@/hooks/base/useRouteTabItemLabel";
import { useSession } from "@/hooks/base/useSession";
import { useUrlState } from "@/hooks/base/useUrlState";
import type { ModulePageProps } from "@/lib/base/module-tree";
import { inventoryErrorOf } from "@/lib/project/lottery/inventory-error";

import { BookHeader } from "./BookHeader";
import { BookInfoCards } from "./BookInfoCards";
import { BookTimeline } from "./BookTimeline";
import { MarkSkipsDialog } from "./MarkSkipsDialog";
import { ScrapTicketsDialog } from "./ScrapTicketsDialog";
import { SelectionBar } from "./SelectionBar";
import { SkipCorrectionDialog } from "./SkipCorrectionDialog";
import { SkipNotPurchasedSlot } from "./SkipNotPurchasedDialog";
import { UndoScrapDialog } from "./UndoScrapDialog";
import {
  bookCellsOf,
  bookLegendOf,
  bookSelectableOf,
  hasUnmatched,
  isRecoverable,
  isSelectable,
  selectionActionsOf,
} from "./book-cells";
import { useBookOpening } from "./useBookOpening";

type Detail = LotteryInventoryBookDetailFieldsFragment;
type Ticket = Detail["tickets"][number];

/** 期初更正的兩個對話框 → 更正方向。 */
const FIX_TO: Partial<Record<string, "unsold" | "opening_sold">> = {
  fixToUnsold: "unsold",
  fixToOpeningSold: "opening_sold",
};

/** 開著期初更正時才畫對話框(`to` 沒給 = 不畫)。 */
const OpeningFixSlot = ({
  to,
  ...props
}: Omit<OpeningFixDialogProps, "to"> & {
  to: OpeningFixDialogProps["to"] | undefined;
}) => (to === undefined ? null : <OpeningFixDialog to={to} {...props} />);

/** 查刮刮樂帶來的張號(`?ticket=071`):打開時標亮(選起來)那一張。 */
const ticketSchema = z.string().default("");

/**
 * 本的詳情(隱藏頁 `inventory.book-page`;Figma IN-03 125:1159 / 整本待查 125:1699、IN-03-2a / 2b、IN-03-3;
 * 規格 7.3、張數店規格 7.8、7.10):頁首(遊戲 · 本號、面額 · 張號、狀態、[標跳號] [更正跳號],手機收成 [跳號 ▾])
 * → 整本待查時的狀態列 [整本尋回] → 來源 / 所在 / 成本(`show-cost`)→ 張數格子(選張後上方出現操作列:
 * 未售 → [報廢](只能報拆過的本在庫存的張,其他停用並寫原因);待查 / 遺失 → [尋回];報廢 → [撤銷報廢])
 * → 事件時間軸。[更正跳號] 開 `SkipCorrectionDialog`:先刷實體在手上的跳號、再點缺的那張。按鈕依 api 的 `abilities`(沒有權限的按鈕不顯示)。別店的張(`operable = false`)
 * 顯示「其他分店」、不能選;尋回不換店(每張回到自己所在分店的庫存)。
 */
export const BookPage = ({ routeParam }: ModulePageProps) => {
  const t = useTranslations("admin.lotteryInventory");
  const { session } = useSession();
  const id = routeParam ?? "";
  const [ticketParam] = useUrlState("ticket", ticketSchema);
  const [selected, setSelected] = useState<string[]>(
    ticketParam === "" ? [] : [ticketParam],
  );
  const [dialog, setDialog] = useState<
    | "correctSkip"
    | "markSkips"
    | "scrap"
    | "undoScrap"
    | "recover"
    | "recoverAll"
    | "fixToUnsold"
    | "fixToOpeningSold"
    | "skipNotPurchased"
    | null
  >(null);
  const query = useLotteryInventoryBookQuery(
    session.client,
    { id },
    { enabled: id !== "", retry: false },
  );
  const detail = query.data?.lotteryInventoryBook.item ?? null;
  const opening = useBookOpening(detail);
  useRouteTabItemLabel(
    detail === null
      ? null
      : t("book.tabLabel", {
          key: displayBookKey(detail.book.gameCode, detail.book.bookNo),
        }),
    "view",
  );

  if (query.isLoading) {
    return <CircularProgress aria-label={t("book.loading")} />;
  }
  if (detail === null) {
    return (
      <Alert severity="error">
        {t(
          `errors.${query.error === null ? "NOT_FOUND" : inventoryErrorOf(query.error).code}`,
        )}
      </Alert>
    );
  }

  const { book, abilities } = detail;
  // 別店的張不能選:`?ticket=` 帶來的別店張不畫成已選(格子顯示「其他分店」)
  const selectedTickets: Ticket[] = detail.tickets.filter(
    (ticket) => isSelectable(ticket) && selected.includes(ticket.ticketNo),
  );
  const selectedNos = selectedTickets.map((ticket) => ticket.ticketNo);
  const actions = selectionActionsOf(selectedTickets, abilities.bookOpened);
  // [整本尋回] 只算自己能操作的張(別店的張只能看)
  const missingTickets = detail.tickets.filter(isRecoverable);
  const clearSelection = () => {
    setSelected([]);
  };
  const recoverTickets =
    dialog === "recoverAll" ? missingTickets : selectedTickets;

  return (
    <Stack
      spacing={2}
      sx={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        pb: 2,
        "& > *": { flexShrink: 0 },
      }}
    >
      <BookHeader
        detail={detail}
        canRecoverAll={abilities.canRecover && missingTickets.length > 0}
        onMarkSkips={() => {
          setDialog("markSkips");
        }}
        onCorrectSkip={() => {
          setDialog("correctSkip");
        }}
        onRecoverAll={() => {
          setDialog("recoverAll");
        }}
      />
      <BookInfoCards detail={detail} />

      <Card sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="subtitle1" color="textPrimary">
          {t("book.grid")}
        </Typography>
        <SelectionBar
          tickets={selectedTickets}
          scrap={
            actions.showScrap && abilities.canScrap
              ? { block: actions.scrapBlock }
              : null
          }
          canUndoScrap={actions.canUndoScrap && abilities.canScrap}
          canRecover={actions.canRecover && abilities.canRecover}
          onScrap={() => {
            setDialog("scrap");
          }}
          onUndoScrap={() => {
            setDialog("undoScrap");
          }}
          onRecover={() => {
            setDialog("recover");
          }}
          {...opening.actionsOf(actions)}
          onFixToUnsold={() => {
            setDialog("fixToUnsold");
          }}
          onFixToOpeningSold={() => {
            setDialog("fixToOpeningSold");
          }}
          canSkipNotPurchased={
            actions.canSkipNotPurchased && abilities.canSkipNotPurchased
          }
          onSkipNotPurchased={() => {
            setDialog("skipNotPurchased");
          }}
          onClear={clearSelection}
        />
        <Box sx={{ mt: 1.5, maxWidth: 640 }}>
          <TicketGrid
            cells={bookCellsOf(detail.tickets, opening.cells)}
            selectableStates={bookSelectableOf(abilities.canSkipNotPurchased)}
            selected={selectedNos}
            onSelectedChange={setSelected}
            legendItems={bookLegendOf(detail.tickets)}
            {...opening.gridLabels}
            {...(hasUnmatched(detail.tickets) && {
              legendNote: t("book.dashedNote"),
            })}
            summary={false}
          />
        </Box>
      </Card>

      <Card sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="subtitle1" color="textPrimary" sx={{ mb: 1.5 }}>
          {t("book.timeline")}
        </Typography>
        <BookTimeline events={detail.events} />
      </Card>

      {dialog === "markSkips" ? (
        <MarkSkipsDialog
          detail={detail}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === "correctSkip" ? (
        <SkipCorrectionDialog
          detail={detail}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      <OpeningFixSlot
        orgId={book.org.id}
        book={book}
        tickets={selectedTickets}
        to={FIX_TO[dialog ?? ""]}
        onClose={() => {
          setDialog(null);
        }}
        onFixed={clearSelection}
      />
      <SkipNotPurchasedSlot
        open={dialog === "skipNotPurchased"}
        detail={detail}
        tickets={selectedTickets}
        onClose={() => {
          setDialog(null);
        }}
        onSkipped={clearSelection}
      />
      {dialog === "undoScrap" ? (
        <UndoScrapDialog
          detail={detail}
          tickets={selectedTickets}
          onClose={() => {
            setDialog(null);
          }}
          onUndone={clearSelection}
        />
      ) : null}
      {dialog === "scrap" ? (
        <ScrapTicketsDialog
          detail={detail}
          tickets={selectedTickets}
          onClose={() => {
            setDialog(null);
          }}
          onScrapped={clearSelection}
        />
      ) : null}
      {dialog === "recover" || dialog === "recoverAll" ? (
        <RecoverTicketDialog
          book={book}
          tickets={recoverTickets.map((ticket) => ({
            ...ticket,
            orgName: ticket.org.name,
          }))}
          keepStore
          onClose={() => {
            setDialog(null);
          }}
          onRecovered={clearSelection}
        />
      ) : null}
    </Stack>
  );
};
