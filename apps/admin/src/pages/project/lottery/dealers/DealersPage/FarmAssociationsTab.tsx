import { useTranslations } from "use-intl";

import {
  type LotteryFarmAssociationFieldsFragment,
  type LotteryFarmAssociationStatus,
  useLotteryFarmAssociationsQuery,
} from "@repo/graphql";
import { Box } from "@repo/ui/box";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import type { TableColumn } from "@repo/ui/table";
import { Tag } from "@repo/ui/tag";
import { TextField } from "@repo/ui/text-field";

import { FilterDrawer } from "@/components/base/FilterDrawer/FilterDrawer";
import { useSession } from "@/hooks/base/useSession";
import { useUrlState } from "@/hooks/base/useUrlState";
import { AccountsList } from "@/pages/project/lottery/accounts/AccountsList/AccountsList";

import { DEALERS_PAGE_SIZE } from "../dealers-keys";
import { DEALERS_LIST_KEY, farmAssociationsListSchema } from "../dealers-list";
import {
  FARM_ASSOCIATION_STATUSES,
  FARM_ASSOCIATION_STATUS_LABELS,
  FARM_ASSOCIATION_STATUS_TONES,
} from "../farm-association-labels";
import type { DealersTabProps } from "./ClassADealersTab";
import { DealersPager } from "./DealersPager";

const ALL = "" as const;
const TABLE_MIN_WIDTH = 720;

/**
 * 農會分頁(客戶回饋 2026-12;Figma DE-12):篩選 狀態、關鍵字(名稱、地址、電話);
 * 欄位 農會名稱、地址、電話、綁定的甲類(N 位)、狀態、備註。點一列進農會詳情頁。
 * 平板 / 手機的狀態收進 [篩選] 抽屜,手機每列一張卡片(同批售客戶分頁)。
 */
export const FarmAssociationsTab = ({ access }: DealersTabProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const { session } = useSession();
  const [filters, setFilters] = useUrlState(
    DEALERS_LIST_KEY,
    farmAssociationsListSchema,
  );
  const list = useLotteryFarmAssociationsQuery(session.client, {
    input: {
      status: filters.status,
      keyword: filters.keyword === "" ? null : filters.keyword,
      page: filters.page,
      pageSize: DEALERS_PAGE_SIZE,
    },
  });
  const none = t("common.none");
  const { farmAssociationView } = access.routes;

  const columns: TableColumn<LotteryFarmAssociationFieldsFragment>[] = [
    {
      key: "name",
      header: t("farm.fields.name"),
      isEmphasized: true,
      render: (row) => row.name ?? t("farm.unnamed"),
    },
    {
      key: "address",
      header: t("farm.fields.address"),
      render: (row) => row.address ?? none,
    },
    {
      key: "phone",
      header: t("farm.fields.phone"),
      render: (row) => row.phone ?? none,
    },
    {
      key: "boundDealerCount",
      header: t("farm.fields.boundDealers"),
      render: (row) =>
        t("farm.boundCount", { count: String(row.boundDealerCount) }),
    },
    {
      key: "status",
      header: t("farm.fields.status"),
      render: (row) => (
        <Tag
          tone={FARM_ASSOCIATION_STATUS_TONES[row.status]}
          label={t(FARM_ASSOCIATION_STATUS_LABELS[row.status])}
        />
      ),
    },
    {
      key: "note",
      header: t("fields.note"),
      render: (row) => row.note ?? none,
    },
  ];

  return (
    <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
      <FilterDrawer<LotteryFarmAssociationStatus | null>
        value={filters.status}
        emptyValue={null}
        activeCount={filters.status === null ? 0 : 1}
        onApply={(status) => {
          setFilters((current) => ({ ...current, status, page: 1 }));
        }}
        renderFields={(value, change) => (
          <SelectField<LotteryFarmAssociationStatus | typeof ALL>
            label={t("farm.fields.status")}
            value={value ?? ALL}
            displayEmpty
            size="small"
            sx={{ minWidth: 140 }}
            options={[
              { value: ALL, label: t("common.all") },
              ...FARM_ASSOCIATION_STATUSES.map((status) => ({
                value: status,
                label: t(FARM_ASSOCIATION_STATUS_LABELS[status]),
              })),
            ]}
            onChange={(next) => {
              change(next === ALL ? null : next);
            }}
          />
        )}
        search={
          <TextField
            label={t("farm.keyword")}
            value={filters.keyword}
            size="small"
            sx={{ minWidth: { xs: 0, lg: 320 }, flex: { xs: 1, lg: "none" } }}
            onChange={(event) => {
              setFilters((current) => ({
                ...current,
                keyword: event.target.value,
                page: 1,
              }));
            }}
          />
        }
      />
      <Box sx={{ flex: 1, minHeight: 0 }}>
        <AccountsList
          columns={columns}
          rows={list.data?.lotteryFarmAssociations.items ?? []}
          getRowKey={(row) => row.id}
          isLoading={list.isLoading}
          emptyMessage={t("common.empty")}
          minWidth={TABLE_MIN_WIDTH}
          aria-label={t("farm.listAria")}
          card={{ title: ["name"], tag: "status" }}
          {...(farmAssociationView === null
            ? {}
            : {
                onRowClick: (row: LotteryFarmAssociationFieldsFragment) => {
                  access.goTo(farmAssociationView, row.id);
                },
              })}
        />
      </Box>
      <DealersPager
        totalCount={list.data?.lotteryFarmAssociations.totalCount ?? 0}
        page={filters.page}
        onPageChange={(page) => {
          setFilters((current) => ({ ...current, page }));
        }}
      />
    </Stack>
  );
};
