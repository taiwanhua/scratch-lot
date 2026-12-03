import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import {
  INVENTORY_BOOK_FILTER_STATES,
  displayBookNo,
} from "@repo/domain/project/lottery";
import {
  type LotteryInventoryBookFieldsFragment,
  useLotteryGamesQuery,
  useLotteryInventoryBooksQuery,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { Pagination } from "@repo/ui/pagination";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { Table, type TableColumn } from "@repo/ui/table";
import { Tag } from "@repo/ui/tag";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { DateFilterPicker } from "@/components/base/DateFilterPicker/DateFilterPicker";
import { OrgTreeSelect } from "@/components/base/OrgTreeSelect/OrgTreeSelect";
import { useMe } from "@/hooks/base/useMe";
import { useSession } from "@/hooks/base/useSession";
import { useTemporalText } from "@/hooks/base/useTemporalText";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import { useUrlState } from "@/hooks/base/useUrlState";
import { localDayInstantOf } from "@/lib/base/form-engine/local-day";

import { nextDayText } from "../../accounts/CashLedgerTab/next-day";
import {
  BOOKS_TABLE_MIN_WIDTH,
  holdingsText,
  moneyText,
} from "../inventory-config";
import { useInventoryAccess } from "../useInventoryAccess";
import { stockSchema } from "./stock-filters";

type Book = LotteryInventoryBookFieldsFragment;

/** 來源篩選的選項(期初建檔規格 5.3;api `LotteryInventoryBooksInput.source`)。 */
const SOURCE_OPTIONS = ["purchase", "opening"] as const;

/** 每頁本數(api 分頁;上限 100)。 */
const STOCK_PAGE_SIZE = 50;

/** 「全部」(不篩)的選項值。 */
const ALL = "";

/** 遊戲下拉一次載入的筆數(api 上限)。 */
const GAME_OPTIONS_PAGE_SIZE = 100;

/**
 * 庫存分頁(Figma IN-01 91:17;規格 7.3):分店選擇器(看得到的範圍,預設目前組織,記在網址)→
 * 篩選(遊戲、狀態、來源、批購日、本號)→ 以本為單位的列表(資料庫分頁;所在分店只算未售,拆開的本顯示
 * 「台北 70 / 新竹 30」)。點一列進本的詳情。
 */
export const StockTab = () => {
  const t = useTranslations("admin.lotteryInventory.stock");
  const tStates = useTranslations("admin.lotteryInventory.bookStates");
  const { session } = useSession();
  const me = useMe();
  const navigate = useNavigate();
  const access = useInventoryAccess();
  const temporal = useTemporalText();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const [filters, setFilters] = useUrlState("stock", stockSchema);
  // 改篩選回到第 1 頁
  const patch = (next: Partial<typeof filters>) => {
    setFilters((current) => ({ ...current, page: 1, ...next }));
  };
  const orgId =
    filters.org === "" ? (me.data?.me.currentOrg?.id ?? "") : filters.org;

  const games = useLotteryGamesQuery(session.client, {
    input: { page: 1, pageSize: GAME_OPTIONS_PAGE_SIZE },
  });
  const query = useLotteryInventoryBooksQuery(
    session.client,
    {
      input: {
        orgId,
        page: filters.page,
        pageSize: STOCK_PAGE_SIZE,
        ...(filters.game === ALL ? {} : { gameId: filters.game }),
        ...(filters.state === ALL ? {} : { state: filters.state }),
        ...(filters.from === ""
          ? {}
          : { purchasedFrom: localDayInstantOf(filters.from, timezone) }),
        ...(filters.to === ""
          ? {}
          : {
              purchasedTo: localDayInstantOf(nextDayText(filters.to), timezone),
            }),
        ...(filters.bookNo.trim() === ""
          ? {}
          : { bookNo: filters.bookNo.trim() }),
        ...(filters.source === ALL ? {} : { source: filters.source }),
      },
    },
    { enabled: orgId !== "" },
  );
  const rows = query.data?.lotteryInventoryBooks.items ?? [];
  const estimated = rows.some((row) => row.unmatchedCount > 0);
  const totalCount = query.data?.lotteryInventoryBooks.totalCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / STOCK_PAGE_SIZE));

  const columns: TableColumn<Book>[] = [
    {
      key: "bookNo",
      header: t("columns.bookNo"),
      isEmphasized: true,
      render: (row) => displayBookNo(row.bookNo),
    },
    {
      key: "game",
      header: t("columns.game"),
      render: (row) => `${row.gameCode} ${row.gameName}`,
    },
    {
      key: "unitPrice",
      header: t("columns.unitPrice"),
      align: "right",
      render: (row) => moneyText(row.unitPrice),
    },
    {
      key: "holdings",
      header: t("columns.holdings"),
      // 已批售的本寫買方(批售客戶;Figma IN-01-2)
      render: (row) => {
        if (row.holdings.length > 0) {
          return holdingsText(row.holdings);
        }
        return row.wholesaleCustomerName == null
          ? row.org.name
          : t("wholesaledHolding", { customer: row.wholesaleCustomerName });
      },
    },
    {
      key: "remaining",
      // 有系統預設帶入的張(未對號)的本:逐本剩餘是估算,標「約」(張數店規格 13.2,Figma CS-22;遊戲合計精確)
      header: estimated
        ? t("columns.remainingEstimated")
        : t("columns.remaining"),
      align: "right",
      // 零散本(有未進貨的張):剩餘 / 總張數只算進貨的張,旁邊常駐「零散 已進 / 標準張數」(Figma IN-03-7)
      render: (row) => {
        const text = t(
          row.unmatchedCount > 0 ? "remainingEstimated" : "remaining",
          { remaining: row.remainingCount, total: row.totalCount },
        );
        return row.notPurchasedCount > 0 ? (
          <Stack
            direction="row"
            sx={{ gap: 1, alignItems: "center", justifyContent: "flex-end" }}
          >
            {text}
            <Tag
              tone="primary"
              label={t("scatteredTag", {
                purchased: row.totalCount,
                standard: row.standardTickets,
              })}
            />
          </Stack>
        ) : (
          text
        );
      },
    },
    {
      key: "pendingSkip",
      header: t("columns.pendingSkip"),
      render: (row) =>
        row.pendingSkipCount > 0 ? (
          <Tag tone="warning" label={String(row.pendingSkipCount)} />
        ) : (
          t("none")
        ),
    },
    {
      key: "purchasedAt",
      header: t("columns.purchasedAt"),
      // 期初建檔的本沒有批購日、批購甲類(期初建檔規格 5.3)
      render: (row) => {
        if (row.source === "opening") {
          return t("preExisting");
        }
        return row.purchasedAt
          ? temporal(row.purchasedAt, "monthDay")
          : t("none");
      },
    },
    {
      key: "dealer",
      header: t("columns.dealer"),
      // 甲類沒有共用給讀者的分店時 api 回空名稱
      render: (row) => {
        if (row.source === "opening") {
          return t("preExisting");
        }
        return row.purchaseDealer
          ? row.purchaseDealer.name || t("hiddenName")
          : t("none");
      },
    },
  ];

  const gameOptions = [
    { value: ALL, label: t("filters.all") },
    ...(games.data?.lotteryGames.items ?? []).map((game) => ({
      value: game.id,
      label: `${game.gameCode} ${game.name}`,
    })),
  ];
  const stateOptions = [
    { value: ALL, label: t("filters.all") },
    ...INVENTORY_BOOK_FILTER_STATES.map((value) => ({
      value,
      label: tStates(value),
    })),
  ];
  const sourceOptions = [
    { value: ALL, label: t("filters.all") },
    ...SOURCE_OPTIONS.map((value) => ({
      value,
      label: t(`sourceOptions.${value}`),
    })),
  ];
  const bookRoute = access.bookRoute;
  const rowClick =
    bookRoute === null
      ? {}
      : {
          onRowClick: (row: Book) => {
            void navigate(`${bookRoute}/${row.id}`);
          },
        };

  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
      <Box
        sx={{
          display: "grid",
          gap: 1.5,
          gridTemplateColumns: {
            xs: "1fr",
            sm: "repeat(2, minmax(0, 1fr))",
            md: "repeat(4, minmax(0, 1fr))",
            lg: "repeat(7, minmax(0, 1fr))",
          },
        }}
      >
        <OrgTreeSelect
          scope="visible"
          label={t("filters.org")}
          value={orgId === "" ? [] : [orgId]}
          size="small"
          fullWidth
          onChange={(ids) => {
            patch({ org: ids.at(0) ?? "" });
          }}
        />
        <SelectField
          label={t("filters.game")}
          value={filters.game}
          size="small"
          displayEmpty
          fullWidth
          options={gameOptions}
          onChange={(value: string) => {
            patch({ game: value });
          }}
        />
        <SelectField
          label={t("filters.state")}
          value={filters.state}
          size="small"
          displayEmpty
          fullWidth
          options={stateOptions}
          onChange={(value: string) => {
            patch({ state: value });
          }}
        />
        <SelectField
          label={t("filters.source")}
          value={filters.source}
          size="small"
          displayEmpty
          fullWidth
          options={sourceOptions}
          onChange={(value: string) => {
            patch({ source: value });
          }}
        />
        <DateFilterPicker
          label={t("filters.purchasedFrom")}
          value={filters.from === "" ? null : filters.from}
          size="small"
          onChange={(value) => {
            patch({ from: value ?? "" });
          }}
        />
        <DateFilterPicker
          label={t("filters.purchasedTo")}
          value={filters.to === "" ? null : filters.to}
          size="small"
          onChange={(value) => {
            patch({ to: value ?? "" });
          }}
        />
        <TextField
          label={t("filters.bookNo")}
          value={filters.bookNo}
          size="small"
          fullWidth
          slotProps={{ htmlInput: { inputMode: "numeric" } }}
          onChange={(event) => {
            patch({ bookNo: event.target.value });
          }}
        />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <Table
          aria-label={t("listAria")}
          columns={columns}
          rows={rows}
          getRowKey={(row) => row.id}
          isLoading={query.isLoading}
          emptyMessage={orgId === "" ? t("pickOrg") : t("empty")}
          minWidth={BOOKS_TABLE_MIN_WIDTH}
          {...rowClick}
        />
      </Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="body2" color="textSecondary" sx={{ flex: 1 }}>
          {t("total", { count: totalCount })}
        </Typography>
        <Pagination
          count={pageCount}
          page={filters.page}
          onChange={(_event, page) => {
            setFilters((current) => ({ ...current, page }));
          }}
        />
      </Stack>
    </Stack>
  );
};
