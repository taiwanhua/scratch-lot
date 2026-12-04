import { useNavigate } from "react-router";
import { useTranslations } from "use-intl";

import { isExpiryFilterState } from "@repo/domain/project/lottery";
import { STANDARD_UNIT_PRICES } from "@repo/domain/project/lottery-master-data";
import { isTagPaletteKey } from "@repo/domain/tag-palette";
import {
  type LotteryGameFieldsFragment,
  useLotteryGamesQuery,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { useBreakpointDown } from "@repo/ui/media-query";
import { Pagination } from "@repo/ui/pagination";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { Table, type TableColumn } from "@repo/ui/table";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { FilterDrawer } from "@/components/base/FilterDrawer/FilterDrawer";
import { TagPaletteChip } from "@/components/base/TagPaletteChip/TagPaletteChip";
import { DiscontinuedDate } from "@/components/project/lottery/DiscontinuedDate/DiscontinuedDate";
import { useDiscontinuedFilterOptions } from "@/components/project/lottery/DiscontinuedDate/useDiscontinuedLabel";
import { useSession } from "@/hooks/base/useSession";
import { useTemporalText } from "@/hooks/base/useTemporalText";
import { useUrlState } from "@/hooks/base/useUrlState";

import { GameStatusTag } from "../GameStatusTag/GameStatusTag";
import {
  GAMES_TABLE_MIN_WIDTH,
  MASTER_DATA_PAGE_SIZE,
} from "../master-data-config";
import { GameCards } from "./GameCards";
import {
  GAMES_LIST_KEY,
  type GamesListFilters,
  gamesListSchema,
} from "./games-list";

export interface GamesTabProps {
  /** 詳情頁的路由;沒綁詳情頁 → 列不能點 */
  viewRoute: string | null;
}

const ALL = "all";

type DrawerFilters = Pick<
  GamesListFilters,
  "status" | "unitPrice" | "discontinued"
>;

/** 抽屜的 [清除]:狀態、面額、停售日都是「全部」。 */
const EMPTY_FILTERS: DrawerFilters = {
  status: "",
  unitPrice: null,
  discontinued: "",
};

const isDiscontinuedFilter = (
  value: string,
): value is DrawerFilters["discontinued"] =>
  value === "" || isExpiryFilterState(value);

/** 金額顯示千分位(與 Figma 一致)。 */
const formatAmount = (value: number) => value.toLocaleString("en-US");

/**
 * 遊戲分頁(Figma MD-01 97:17、MD-01-2 1067:21720):篩選列(狀態、面額、停售日、關鍵字)+ 表格;
 * 手機改卡片(RW-01)。停售日 30 天內 / 已過的販售中遊戲掛標籤(2026-12 客戶回饋 L1;排序不變,仍依代號)。
 * 點一列進詳情頁。篩選放網址 `?games=`。
 */
export const GamesTab = ({ viewRoute }: GamesTabProps) => {
  const t = useTranslations("admin.lotteryMasterData.games");
  const tStatus = useTranslations("admin.lotteryMasterData.status");
  const { session } = useSession();
  const navigate = useNavigate();
  const isMobile = useBreakpointDown("sm");
  const temporal = useTemporalText();
  const [filters, setFilters] = useUrlState(GAMES_LIST_KEY, gamesListSchema);

  const query = useLotteryGamesQuery(session.client, {
    input: {
      page: filters.page,
      pageSize: MASTER_DATA_PAGE_SIZE,
      status: filters.status === "" ? null : filters.status,
      unitPrice: filters.unitPrice,
      discontinued: filters.discontinued === "" ? null : filters.discontinued,
      keyword: filters.keyword.trim() === "" ? null : filters.keyword.trim(),
    },
  });
  const rows = query.data?.lotteryGames.items ?? [];
  const totalCount = query.data?.lotteryGames.totalCount ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / MASTER_DATA_PAGE_SIZE));

  let open: ((row: LotteryGameFieldsFragment) => void) | undefined;
  if (viewRoute !== null) {
    open = (row) => {
      void navigate(`${viewRoute}/${row.id}`);
    };
  }

  const rowClick = open === undefined ? {} : { onRowClick: open };

  const columns: TableColumn<LotteryGameFieldsFragment>[] = [
    {
      key: "gameCode",
      header: t("columns.gameCode"),
      width: 80,
      render: (row) => row.gameCode,
    },
    {
      key: "name",
      header: t("columns.name"),
      isEmphasized: true,
      render: (row) => row.name,
    },
    {
      key: "color",
      header: t("columns.color"),
      width: 80,
      render: (row) =>
        isTagPaletteKey(row.color) ? (
          <TagPaletteChip paletteKey={row.color} />
        ) : null,
    },
    {
      key: "unitPrice",
      header: t("columns.unitPrice"),
      align: "right",
      render: (row) => formatAmount(row.unitPrice),
    },
    {
      key: "ticketsPerBook",
      header: t("columns.ticketsPerBook"),
      align: "right",
      render: (row) => formatAmount(row.ticketsPerBook),
    },
    {
      key: "bookPrice",
      header: t("columns.bookPrice"),
      align: "right",
      render: (row) => formatAmount(row.bookPrice),
    },
    {
      key: "defaultRate",
      header: t("columns.defaultRate"),
      align: "right",
      render: (row) => t("rate", { rate: row.defaultRate }),
    },
    {
      key: "status",
      header: t("columns.status"),
      render: (row) => <GameStatusTag status={row.status} />,
    },
    {
      key: "launchedAt",
      header: t("columns.launchedAt"),
      render: (row) => (row.launchedAt ? temporal(row.launchedAt, "date") : ""),
    },
    {
      key: "discontinuedAt",
      header: t("columns.discontinuedAt"),
      render: (row) => (
        <DiscontinuedDate
          discontinuedAt={row.discontinuedAt}
          state={row.discontinuedState}
          days={row.daysToDiscontinued}
        />
      ),
    },
    {
      key: "claimDeadline",
      header: t("columns.claimDeadline"),
      render: (row) =>
        row.claimDeadline ? temporal(row.claimDeadline, "date") : "",
    },
  ];
  const discontinuedOptions = useDiscontinuedFilterOptions(t("filters.all"));

  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
      <FilterDrawer
        value={{
          status: filters.status,
          unitPrice: filters.unitPrice,
          discontinued: filters.discontinued,
        }}
        emptyValue={EMPTY_FILTERS}
        activeCount={
          (filters.status === "" ? 0 : 1) +
          (filters.unitPrice === null ? 0 : 1) +
          (filters.discontinued === "" ? 0 : 1)
        }
        onApply={(next) => {
          setFilters((current) => ({ ...current, ...next, page: 1 }));
        }}
        renderFields={(value, change) => (
          <>
            <SelectField
              label={t("filters.status")}
              size="small"
              value={value.status === "" ? ALL : value.status}
              options={[
                { value: ALL, label: t("filters.all") },
                { value: "on_sale", label: tStatus("on_sale") },
                { value: "discontinued", label: tStatus("discontinued") },
              ]}
              onChange={(next) => {
                change({ ...value, status: next === ALL ? "" : next });
              }}
              sx={{ minWidth: 140 }}
            />
            <SelectField
              label={t("filters.unitPrice")}
              size="small"
              value={value.unitPrice === null ? ALL : String(value.unitPrice)}
              options={[
                { value: ALL, label: t("filters.all") },
                ...STANDARD_UNIT_PRICES.map((price) => ({
                  value: String(price),
                  label: formatAmount(price),
                })),
              ]}
              onChange={(next) => {
                change({
                  ...value,
                  unitPrice: next === ALL ? null : Number(next),
                });
              }}
              sx={{ minWidth: 140 }}
            />
            <SelectField
              label={t("filters.discontinued")}
              size="small"
              value={value.discontinued === "" ? ALL : value.discontinued}
              options={discontinuedOptions.map((option) =>
                option.value === "" ? { ...option, value: ALL } : option,
              )}
              onChange={(next) => {
                const discontinued = next === ALL ? "" : next;
                if (isDiscontinuedFilter(discontinued)) {
                  change({ ...value, discontinued });
                }
              }}
              sx={{ minWidth: 160 }}
            />
          </>
        )}
        search={
          <TextField
            label={t("filters.keyword")}
            size="small"
            value={filters.keyword}
            onChange={(event) => {
              setFilters((current) => ({
                ...current,
                keyword: event.target.value,
                page: 1,
              }));
            }}
            sx={{ minWidth: 220, flex: { xs: 1, lg: "none" } }}
          />
        }
      />

      <Box sx={{ flex: 1, minHeight: 0 }}>
        {isMobile ? (
          <GameCards rows={rows} isLoading={query.isLoading} onOpen={open} />
        ) : (
          <Table
            aria-label={t("listAria")}
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            isLoading={query.isLoading}
            emptyMessage={t("empty")}
            minWidth={GAMES_TABLE_MIN_WIDTH}
            {...rowClick}
          />
        )}
      </Box>

      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Typography variant="body2" color="textSecondary" sx={{ flex: 1 }}>
          {t("total", { total: totalCount })}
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
