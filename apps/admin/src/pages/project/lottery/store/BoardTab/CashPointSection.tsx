import { Fragment, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import { displayBookNo } from "@repo/domain/project/lottery";
import { isTagPaletteKey } from "@repo/domain/tag-palette";
import type { LotteryStoreBoardQuery } from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Stack } from "@repo/ui/stack";
import { tagPaletteColorOf } from "@repo/ui/theme";
import { Typography } from "@repo/ui/typography";

import { BoardBookCard } from "@/components/project/lottery/BoardBookCard/BoardBookCard";
import {
  CashPointHeader,
  type CashPointHeaderAction,
} from "@/components/project/lottery/CashPointHeader/CashPointHeader";
import { SaleEligibilityTag } from "@/components/project/lottery/SaleEligibilityTag/SaleEligibilityTag";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import { localPartsOf } from "@/lib/project/schedule-roster";

import { moneyText } from "../store-text";
import { isCountBoard } from "./sales/card-cells";

export type BoardCashPoint =
  LotteryStoreBoardQuery["lotteryStoreBoard"]["item"]["cashPoints"][number];

export interface CashPointSectionProps {
  point: BoardCashPoint;
  isLocal: boolean;
  actions: readonly CashPointHeaderAction[];
  /** 點負責人那一行(班次資訊) */
  onShiftInfo: (shiftId: string) => void;
  /** 展開中的卡片(本 id);沒有 = null(一次只展開一張,規格 6.2) */
  expandedBookId?: string | null;
  /** 點卡片(展開 / 收合);不給 = 卡片不能點 */
  onBookClick?: (bookId: string) => void;
  /** 展開的內容(放在那張卡片後面、占滿整列) */
  renderExpanded?: (book: BoardCashPoint["books"][number]) => ReactNode;
  /**
   * 這家店實際的盤點制度:張數店與轉換中同遊戲的本排在一起、上方一列「遊戲名 · 剩 N 張 · M 本」(精確),
   * 每本卡片的剩餘旁加小字「約」(張數店規格 13.2;Figma CS-01a)
   */
  countMode?: string;
  /** 標題列的提醒標籤(全店重刷:「這裡還沒刷遊戲 X」) */
  notices?: readonly string[];
}

/** 卡片左側色條:遊戲顏色(標籤色票);沒設 = 灰。 */
const stripeOf = (color: string | null | undefined): string =>
  isTagPaletteKey(color) ? tagPaletteColorOf(color) : "grey.400";

/**
 * 看板上的一個收銀點:收銀點標題列(名稱、本機 / 狀態、負責人那一行、本班已售、應有現金、按鈕)+
 * 檯面上的本(卡片;點卡片展開由銷售的功能接上)。
 */
export const CashPointSection = ({
  point,
  isLocal,
  actions,
  onShiftInfo,
  expandedBookId = null,
  onBookClick,
  renderExpanded,
  countMode = "numbered",
  notices = [],
}: CashPointSectionProps) => {
  const countBoard = isCountBoard(countMode);
  const t = useTranslations("admin.lotteryStore");
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const shift = point.shift ?? null;
  // 批購甲類:沒有 = 導入前既有(期初建檔沒填)、空字串 = 看不到的甲類(E1)
  const dealerTextOf = (name: string | null | undefined): string => {
    if (name == null) {
      return t("card.dealerPreExisting");
    }
    return name === "" ? t("card.dealerHidden") : name;
  };
  const renderCard = (book: BoardCashPoint["books"][number]) => (
    <BoardBookCard
      key={book.bookId}
      title={t("card.title", {
        code: book.gameCode,
        name: book.gameName,
      })}
      priceText={t("card.price", {
        price: moneyText(book.unitPrice),
      })}
      metaText={t("card.meta", {
        bookNo: displayBookNo(book.bookNo),
        count: book.soldToday,
      })}
      remainingText={t("card.remaining", {
        remaining: book.remaining,
        total: book.total,
      })}
      remaining={book.remaining}
      total={book.total}
      lowStockLabel={book.isLowStock ? t("card.lowStock") : null}
      estimateLabel={countBoard ? t("card.estimate") : null}
      stripeColor={stripeOf(book.color)}
      dealerText={dealerTextOf(book.purchaseDealerName)}
      dealerTag={<SaleEligibilityTag eligibility={book.saleEligibility} />}
      expanded={expandedBookId === book.bookId}
      {...(onBookClick !== undefined && {
        onClick: () => {
          onBookClick(book.bookId);
        },
      })}
    />
  );
  const ownerKey =
    shift?.unmatchedEntry === true ? "header.ownerUnmatched" : "header.owner";
  return (
    <Stack spacing={1.5}>
      <CashPointHeader
        name={point.name}
        notices={notices}
        localLabel={isLocal ? t("header.local") : null}
        isOpen={shift !== null}
        statusLabel={shift === null ? t("header.closed") : t("header.open")}
        detail={
          shift === null
            ? null
            : t(ownerKey, {
                name: shift.openedBy.name,
                time: localPartsOf(shift.openedAt, timezone).time,
              })
        }
        {...(shift === null
          ? {}
          : {
              onDetailClick: () => {
                onShiftInfo(shift.id);
              },
              detailActionLabel: t("header.ownerAction"),
            })}
        stats={
          shift === null
            ? []
            : [
                {
                  key: "sold",
                  label: t("header.sold"),
                  value: t("header.soldValue", {
                    count: shift.soldCount,
                    amount: moneyText(shift.soldAmount),
                  }),
                },
                {
                  key: "expected",
                  label: t("header.expected"),
                  value: moneyText(shift.expectedCash),
                  // 張數店:交班時兌獎以台彩投注機的合計為準(客戶回饋 2026-12 X3)
                  ...(countBoard
                    ? { hint: t("header.expectedCountHint") }
                    : {}),
                },
              ]
        }
        actions={actions}
      />
      {point.books.length > 0 && countBoard ? (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            columnGap: 3,
            rowGap: 1.5,
            alignItems: "flex-start",
          }}
        >
          {point.gameTotals.map((total) => {
            const books = point.books.filter(
              (book) => book.gameId === total.gameId,
            );
            const open = books.find((book) => book.bookId === expandedBookId);
            return (
              <Fragment key={total.gameId}>
                {/*
                  同一遊戲的本包在一個分組框(框線 + 淡底色),本數多時框內換行,
                  一眼看得出框內是同一遊戲的不同本(客戶回饋 2026-12:同遊戲本數多時卡片被切掉)
                */}
                <Stack
                  spacing={1}
                  role="group"
                  aria-label={t("card.title", {
                    code: total.gameCode,
                    name: total.gameName,
                  })}
                  sx={{
                    width: { xs: "100%", sm: "auto" },
                    maxWidth: "100%",
                    minWidth: 0,
                    p: 1.5,
                    border: 1,
                    borderColor: "divider",
                    borderRadius: 2,
                    bgcolor: "action.hover",
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: "baseline" }}
                  >
                    <Typography variant="subtitle2" component="h4">
                      {t("card.title", {
                        code: total.gameCode,
                        name: total.gameName,
                      })}
                    </Typography>
                    <Typography variant="caption" color="textSecondary">
                      {t("card.gameSummary", {
                        remaining: total.remaining,
                        books: total.bookCount,
                      })}
                    </Typography>
                  </Stack>
                  {/* 卡片寬 240px(與編號店格線的最小欄寬一致);放不下就換行,不再固定一列 */}
                  <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5 }}>
                    {books.map((book) => (
                      <Box
                        key={book.bookId}
                        sx={{ width: { xs: "100%", sm: 240 }, minWidth: 0 }}
                      >
                        {renderCard(book)}
                      </Box>
                    ))}
                  </Box>
                </Stack>
                {/* 展開的區塊占滿整列,接在這個遊戲的後面 */}
                {open === undefined ? null : (
                  <Box sx={{ flexBasis: "100%", minWidth: 0 }}>
                    {renderExpanded?.(open)}
                  </Box>
                )}
              </Fragment>
            );
          })}
        </Box>
      ) : null}
      {point.books.length === 0 || countBoard ? null : (
        <Box
          sx={{
            display: "grid",
            gap: 1.5,
            // 展開的區塊占滿整列:同一列後面的卡片往前補,展開區塊落在那張卡片的下一列
            gridAutoFlow: "row dense",
            gridTemplateColumns: {
              xs: "1fr",
              sm: "repeat(auto-fill, minmax(240px, 1fr))",
            },
          }}
        >
          {point.books.map((book) => (
            <Fragment key={book.bookId}>
              {renderCard(book)}
              {expandedBookId === book.bookId ? renderExpanded?.(book) : null}
            </Fragment>
          ))}
        </Box>
      )}
    </Stack>
  );
};
