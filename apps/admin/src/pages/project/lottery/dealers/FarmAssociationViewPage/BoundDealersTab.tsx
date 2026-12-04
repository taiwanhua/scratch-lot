import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  type LotteryDealerFieldsFragment,
  LotteryDealerType,
  useLotteryDealersQuery,
} from "@repo/graphql";
import { DataTable, type DataTableColumn } from "@repo/ui/data-table";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";

import { useSession } from "@/hooks/base/useSession";

import { DealersPager } from "../DealersPage/DealersPager";
import { LicenseExpiryTag } from "../DealersPage/LicenseExpiryTag";
import {
  DEALER_STATUS_LABELS,
  DEALER_STATUS_TONES,
  purchaseTone,
} from "../dealer-labels";
import { DEALERS_PAGE_SIZE } from "../dealers-keys";
import type { DealersAccess } from "../useDealersAccess";

export interface BoundDealersTabProps {
  farmAssociationId: string;
  access: DealersAccess;
}

/**
 * 農會詳情的「綁定的甲類」分頁(Figma DE-13b):讀者看得到的、綁這個農會的甲類;欄位 證號、姓名、共同銷售處所、
 * 距批購、證照到期、狀態。點一列開經銷商詳情。
 */
export const BoundDealersTab = ({
  farmAssociationId,
  access,
}: BoundDealersTabProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const { session } = useSession();
  const [page, setPage] = useState(1);
  const list = useLotteryDealersQuery(session.client, {
    input: {
      type: LotteryDealerType.A,
      farmAssociationId,
      page,
      pageSize: DEALERS_PAGE_SIZE,
    },
  });

  const columns: DataTableColumn<LotteryDealerFieldsFragment>[] = [
    {
      key: "licenseNo",
      header: t("list.columns.licenseNo"),
      width: 120,
      accessor: (row) => row.licenseNo,
    },
    {
      key: "name",
      header: t("list.columns.name"),
      width: 120,
      isEmphasized: true,
      accessor: (row) => row.name,
    },
    {
      key: "coSales",
      header: t("list.columns.coSalesStore"),
      width: 170,
      accessor: (row) =>
        row.coSalesDealer?.storeName ??
        row.coSalesDealer?.name ??
        t("common.none"),
    },
    {
      key: "days",
      header: t("list.columns.daysSincePurchase"),
      width: 110,
      render: ({ row }) => {
        const days = row.daysSinceLastPurchase ?? null;
        return (
          <Tag
            tone={purchaseTone(days)}
            label={
              days === null
                ? t("common.noRecord")
                : t("common.days", { days: String(days) })
            }
          />
        );
      },
    },
    {
      key: "licenseExpiresAt",
      header: t("list.columns.licenseExpiresAt"),
      width: 120,
      render: ({ row }) => <LicenseExpiryTag dealer={row} />,
    },
    {
      key: "status",
      header: t("list.columns.status"),
      width: 100,
      render: ({ row }) => (
        <Tag
          tone={DEALER_STATUS_TONES[row.status]}
          label={t(DEALER_STATUS_LABELS[row.status])}
        />
      ),
    },
  ];

  return (
    <Stack spacing={2}>
      <DataTable
        columns={columns}
        rows={list.data?.lotteryDealers.items ?? []}
        getRowKey={(row) => row.id}
        isLoading={list.isLoading}
        emptyMessage={t("common.empty")}
        size="small"
        aria-label={t("farm.boundAria")}
        onRowClick={
          access.routes.view === null
            ? undefined
            : (row) => {
                access.goTo(access.routes.view, row.id);
              }
        }
      />
      <DealersPager
        totalCount={list.data?.lotteryDealers.totalCount ?? 0}
        page={page}
        onPageChange={setPage}
      />
    </Stack>
  );
};
