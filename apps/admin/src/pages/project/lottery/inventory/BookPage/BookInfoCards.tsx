import { type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import {
  TICKET_STATUS,
  formatTicketRanges,
} from "@repo/domain/project/lottery";
import type { LotteryInventoryBookDetailFieldsFragment } from "@repo/graphql";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

import { useTemporalText } from "@/hooks/base/useTemporalText";

import { moneyText, placeText } from "../inventory-config";
import { useInventoryAccess } from "../useInventoryAccess";
import { EditPurchaseDialog } from "./EditPurchaseDialog";

type Source = LotteryInventoryBookDetailFieldsFragment["sources"][number];

/** 一張小卡:標題 + 「名稱 …… 值」的列。 */
const InfoCard = ({
  title,
  lines,
  action = null,
}: {
  title: string;
  lines: readonly { key: string; label: string; value: ReactNode }[];
  /** 卡片底下的連結(例:[編輯批購資料]) */
  action?: ReactNode;
}) => (
  <Card sx={{ p: 2, flex: 1, minWidth: 0 }}>
    <Typography variant="subtitle2" color="textPrimary">
      {title}
    </Typography>
    <Stack spacing={0.75} sx={{ mt: 1 }}>
      {lines.map((line) => (
        <Stack
          key={line.key}
          direction="row"
          sx={{ justifyContent: "space-between", gap: 2 }}
        >
          <Typography variant="body2">{line.label}</Typography>
          <Typography variant="body2" color="textPrimary">
            {line.value}
          </Typography>
        </Stack>
      ))}
    </Stack>
    {action}
  </Card>
);

interface InfoLine {
  key: string;
  label: string;
  value: ReactNode;
}

/**
 * 來源卡的批購甲類、批購日:進貨的本有甲類才列;期初建檔的本兩行都列,沒填寫「導入前既有」
 * (甲類沒有共用給讀者的分店時 api 回空名稱 →「(看不到)」)。
 */
const purchaseLinesOf = (
  book: LotteryInventoryBookDetailFieldsFragment["book"],
  text: {
    dealer: string;
    purchasedAt: string;
    hidden: string;
    preExisting: string;
    date: (value: string) => string;
  },
): InfoLine[] => {
  const isOpening = book.source === "opening";
  const lines: InfoLine[] = [];
  if (book.purchaseDealer || isOpening) {
    lines.push({
      key: "dealer",
      label: text.dealer,
      value: book.purchaseDealer
        ? book.purchaseDealer.name || text.hidden
        : text.preExisting,
    });
  }
  if (isOpening) {
    lines.push({
      key: "purchasedAt",
      label: text.purchasedAt,
      value:
        book.purchasedAt == null
          ? text.preExisting
          : text.date(book.purchasedAt),
    });
  }
  return lines;
};

/**
 * 本的詳情的三張小卡(Figma IN-03、IN-03-5、IN-04-6、零散本 IN-03-7):來源(進貨單 / 調貨單、批購甲類;期初建檔的本寫建檔人與時間、
 * 批購甲類與批購日(沒填 = 導入前既有),有 `inventory.opening` 時多 [編輯批購資料])、所在(未售的張依分店與收銀點分組)、
 * 成本(要 `inventory.show-cost`;沒有時 api 不回、卡片不顯示)。
 */
export const BookInfoCards = ({
  detail,
}: {
  detail: LotteryInventoryBookDetailFieldsFragment;
}) => {
  const t = useTranslations("admin.lotteryInventory");
  const temporal = useTemporalText();
  const navigate = useNavigate();
  const { wholesaleRoute } = useInventoryAccess();
  const { book } = detail;
  const [isEditingPurchase, setEditingPurchase] = useState(false);
  // 期初建檔的本:來源寫「期初建檔 · 建檔人 · 時間」,批購甲類 / 批購日選填(期初建檔規格 5.3)
  const isOpening = book.source === "opening";
  // 改批購資料同期初更正的權限(`inventory.opening`、期初建檔的本);作廢的本不能改
  const canEditPurchase =
    detail.abilities.canFixOpening && book.status === "normal";
  const sourceText = (source: Source): string => {
    const serial = source.refSerialNo ?? t("stock.none");
    const date = source.at == null ? "" : temporal(source.at, "monthDay");
    switch (source.wholesaleState) {
      case "reviewing": {
        return t("book.wholesaleReviewing", { serial });
      }
      case "voided": {
        return t("book.wholesaleVoided", { serial });
      }
      case "shipped": {
        return source.customerName == null
          ? t("book.wholesaleShipped", { serial, date })
          : t("book.wholesaleShippedTo", {
              serial,
              date,
              customer: source.customerName,
            });
      }
      default: {
        return t("book.sourceValue", { serial, date });
      }
    }
  };
  // 批售單:綁了批售單檢視頁、而且看得到這張單(有單號)才是連結
  const sourceValue = (source: Source): ReactNode =>
    source.wholesaleState != null &&
    source.refId != null &&
    source.refSerialNo != null &&
    wholesaleRoute !== null ? (
      <Button
        variant="text"
        size="small"
        onClick={() => {
          void navigate(`${wholesaleRoute}/${source.refId ?? ""}`);
        }}
      >
        {sourceText(source)}
      </Button>
    ) : (
      sourceText(source)
    );
  const sourceLines = [
    ...(isOpening
      ? [
          {
            key: "opening",
            label: t("book.openingSource"),
            value: t("book.openingSourceValue", {
              name: book.openedBy?.name ?? "",
              time:
                book.openingAt == null
                  ? ""
                  : temporal(book.openingAt, "monthDayTime"),
            }),
          },
        ]
      : []),
    ...detail.sources.map((source, index) => ({
      key: `source-${String(index)}`,
      label: t(`sources.${source.type}`),
      value: sourceValue(source),
    })),
    ...purchaseLinesOf(book, {
      dealer: t("book.dealer"),
      purchasedAt: t("book.purchasedAt"),
      hidden: t("stock.hiddenName"),
      preExisting: t("stock.preExisting"),
      date: (value) => temporal(value, "date"),
    }),
  ];
  const locationLines = detail.locations.map((location, index) => ({
    key: `location-${String(index)}`,
    label: placeText(location.place, (kind) => t(`locations.${kind}`)),
    value: formatTicketRanges(location.ticketNos),
  }));
  // 已批售的張不在任何一家店:寫買方(看不到批售單 → 出貨分店;Figma IN-03-4a)
  const wholesaledNos = detail.tickets
    .filter((ticket) => ticket.status === TICKET_STATUS.wholesaled)
    .map((ticket) => ticket.ticketNo);
  if (wholesaledNos.length > 0) {
    locationLines.push({
      key: "location-wholesaled",
      label: t("book.wholesaledLocation", {
        customer: book.wholesaleCustomerName ?? book.org.name,
      }),
      value: formatTicketRanges(wholesaledNos),
    });
  }
  return (
    <Stack direction={{ xs: "column", md: "row" }} sx={{ gap: 2 }}>
      <InfoCard
        title={t("book.sources")}
        lines={sourceLines}
        action={
          canEditPurchase ? (
            <Button
              variant="text"
              size="small"
              sx={{ mt: 1, px: 0 }}
              onClick={() => {
                setEditingPurchase(true);
              }}
            >
              {t("editPurchase.open")}
            </Button>
          ) : null
        }
      />
      {locationLines.length === 0 ? null : (
        <InfoCard title={t("book.locations")} lines={locationLines} />
      )}
      {detail.cost == null ? null : (
        <InfoCard
          title={t("book.cost")}
          lines={[
            {
              key: "rate",
              label: t("book.rate"),
              value: t(isOpening ? "book.rateValueOpening" : "book.rateValue", {
                rate: detail.cost.rate,
              }),
            },
            // 零散本分兩批以上:逐批列張號、張數、率、成本,再列合計與平均單張成本(Figma IN-03-7)
            ...(detail.cost.batches.length > 1
              ? detail.cost.batches.map((batch, index) => ({
                  key: `batch-${String(index)}`,
                  label: t("book.costBatch", {
                    serial: batch.refSerialNo ?? t("stock.none"),
                    ticketNos: formatTicketRanges(batch.ticketNos),
                  }),
                  value: t("book.costBatchValue", {
                    tickets: batch.ticketNos.length,
                    rate: batch.rate,
                    cost: moneyText(batch.cost),
                  }),
                }))
              : []),
            {
              key: "cost",
              label: t(
                detail.cost.batches.length > 1
                  ? "book.costTotalLabel"
                  : "book.costValueLabel",
              ),
              value: `${moneyText(detail.cost.cost)} / ${moneyText(Math.round(detail.cost.unitCost))}`,
            },
          ]}
        />
      )}
      {isEditingPurchase ? (
        <EditPurchaseDialog
          book={book}
          onClose={() => {
            setEditingPurchase(false);
          }}
        />
      ) : null}
    </Stack>
  );
};
