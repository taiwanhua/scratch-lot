import { useTranslations } from "use-intl";

import {
  type LotteryFarmAssociationFieldsFragment,
  useLotteryFarmAssociationQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { CircularProgress } from "@repo/ui/circular-progress";
import { Stack } from "@repo/ui/stack";
import { Tag } from "@repo/ui/tag";
import { Typography } from "@repo/ui/typography";

import { PageTabs } from "@/components/base/PageTabs/PageTabs";
import { Section } from "@/components/base/Section/Section";
import { useRouteTabItemLabel } from "@/hooks/base/useRouteTabItemLabel";
import { useSession } from "@/hooks/base/useSession";
import { useTemporalText } from "@/hooks/base/useTemporalText";
import type { ModulePageProps } from "@/lib/base/module-tree";

import { FieldGrid } from "../DealerFormPage/DealerFormSections";
import { DealerInfoField } from "../DealerInfoField";
import { SystemInfoFields } from "../SystemInfoFields";
import { dealersErrorKey, dealersErrorOf } from "../dealers-error";
import { SECTION_PAGE_IDS } from "../dealers-keys";
import {
  FARM_ASSOCIATION_STATUS_LABELS,
  FARM_ASSOCIATION_STATUS_TONES,
  farmAssociationNameOf,
} from "../farm-association-labels";
import { useDealersAccess } from "../useDealersAccess";
import { BoundDealersTab } from "./BoundDealersTab";

/**
 * 農會詳情頁(隱藏頁 `dealers.farm-associations.view-page`;客戶回饋 2026-12、Figma DE-13a / DE-13b):
 * 標頭摘要(電話 · 綁定 N 位甲類)+ 分頁 基本資料(①基本資料 ②備註 ③系統資訊(收合))| 綁定的甲類。
 * [編輯] 看 `abilities.canEdit`。
 */
export const FarmAssociationViewPage = ({ routeParam }: ModulePageProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const tErrors = useTranslations("admin.lotteryDealers.errors");
  const { session } = useSession();
  const query = useLotteryFarmAssociationQuery(session.client, {
    id: routeParam ?? "",
  });
  const association = query.data?.lotteryFarmAssociation.item ?? null;
  useRouteTabItemLabel(
    association === null
      ? undefined
      : farmAssociationNameOf(association, t("farm.unnamed")),
    "view",
  );

  if (query.isLoading) {
    return <CircularProgress aria-label={t("common.loading")} />;
  }
  if (association === null) {
    return (
      <Alert severity="error">
        {tErrors(
          query.error === null
            ? "NOT_FOUND"
            : dealersErrorKey(dealersErrorOf(query.error)),
        )}
      </Alert>
    );
  }
  return <FarmAssociationView association={association} />;
};

interface AssociationProps {
  association: LotteryFarmAssociationFieldsFragment;
}

const FarmAssociationView = ({ association }: AssociationProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const access = useDealersAccess();
  const none = t("common.none");

  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: "auto" }}>
      <Stack spacing={2} sx={{ pb: 2 }}>
        {/* 檢視頁的頂部列(REACT-16):左 [← 返回列表],右 [編輯] */}
        <Stack direction="row" sx={{ alignItems: "center", gap: 1.5 }}>
          <Button
            variant="text"
            size="small"
            onClick={() => {
              access.goTo(access.routes.list);
            }}
          >
            {t("actions.backToList")}
          </Button>
          <Box sx={{ flex: 1 }} />
          {association.abilities.canEdit &&
            access.routes.farmAssociationEdit !== null && (
              <Button
                onClick={() => {
                  access.goTo(
                    access.routes.farmAssociationEdit,
                    association.id,
                  );
                }}
              >
                {t("actions.edit")}
              </Button>
            )}
        </Stack>
        <Card sx={{ px: 3, py: 2 }}>
          <Stack spacing={1}>
            <Stack
              direction="row"
              sx={{ alignItems: "center", gap: 1, flexWrap: "wrap" }}
            >
              <Typography variant="h6" component="h1">
                {farmAssociationNameOf(association, t("farm.unnamed"))}
              </Typography>
              <Tag
                tone={FARM_ASSOCIATION_STATUS_TONES[association.status]}
                label={t(FARM_ASSOCIATION_STATUS_LABELS[association.status])}
              />
            </Stack>
            <Typography variant="body2" color="textSecondary">
              {t("farm.summary.header", {
                phone: association.phone ?? none,
                count: String(association.boundDealerCount),
              })}
            </Typography>
          </Stack>
        </Card>

        <PageTabs
          aria-label={t("farm.tabsLabel")}
          items={[
            {
              value: "basic",
              label: t("farm.sections.basic"),
              content: <BasicTab association={association} />,
            },
            {
              value: "dealers",
              label: t("farm.sections.boundDealers"),
              content: (
                <BoundDealersTab
                  farmAssociationId={association.id}
                  access={access}
                />
              ),
            },
          ]}
        />
      </Stack>
    </Box>
  );
};

/** 基本資料分頁:①基本資料 ②備註 ③系統資訊(收合)。 */
const BasicTab = ({ association }: AssociationProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const temporal = useTemporalText();
  const pageId = SECTION_PAGE_IDS.farmAssociationDetail;
  const none = t("common.none");
  return (
    <Stack spacing={2}>
      <Section
        pageId={pageId}
        sectionKey="basic"
        title={t("farm.sections.basic")}
      >
        <FieldGrid>
          <DealerInfoField label={t("farm.fields.name")}>
            {association.name ?? none}
          </DealerInfoField>
          <DealerInfoField label={t("farm.fields.address")}>
            {association.address ?? none}
          </DealerInfoField>
          <DealerInfoField label={t("farm.fields.phone")}>
            {association.phone ?? none}
          </DealerInfoField>
          <DealerInfoField label={t("farm.fields.status")}>
            {t(FARM_ASSOCIATION_STATUS_LABELS[association.status])}
          </DealerInfoField>
        </FieldGrid>
      </Section>
      <Section pageId={pageId} sectionKey="note" title={t("sections.note")}>
        <Typography variant="body2">{association.note ?? none}</Typography>
      </Section>
      <Section
        pageId={pageId}
        sectionKey="system"
        title={t("sections.system")}
        summary={t("farm.summary.system", {
          org: association.ownerOrgName ?? none,
          date: temporal(association.createdAt, "date"),
        })}
        defaultCollapsed
      >
        <SystemInfoFields record={association} />
      </Section>
    </Stack>
  );
};
