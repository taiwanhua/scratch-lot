import { useTranslations } from "use-intl";

import {
  type LotteryFarmAssociationFieldsFragment,
  type LotteryFarmAssociationStatus,
  useLotteryFarmAssociationQuery,
  useLotteryFarmAssociationSameNamesQuery,
} from "@repo/graphql";
import { Alert } from "@repo/ui/alert";
import { Box } from "@repo/ui/box";
import { CircularProgress } from "@repo/ui/circular-progress";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";
import { TextField } from "@repo/ui/text-field";
import { Typography } from "@repo/ui/typography";

import { FormActions } from "@/components/base/FormActions/FormActions";
import { Section } from "@/components/base/Section/Section";
import { ShareOrgsField } from "@/components/base/ShareOrgsField/ShareOrgsField";
import { useRouteTabItemLabel } from "@/hooks/base/useRouteTabItemLabel";
import { useSession } from "@/hooks/base/useSession";
import type { ModulePageProps } from "@/lib/base/module-tree";

import { FieldGrid } from "../DealerFormPage/DealerFormSections";
import { dealersErrorKey, dealersErrorOf } from "../dealers-error";
import { DEALERS_MODULE_KEYS, SECTION_PAGE_IDS } from "../dealers-keys";
import {
  FARM_ASSOCIATION_STATUSES,
  FARM_ASSOCIATION_STATUS_LABELS,
  farmAssociationNameOf,
} from "../farm-association-labels";
import { type DealersAccess, useDealersAccess } from "../useDealersAccess";
import { DeleteFarmAssociationButton } from "./DeleteFarmAssociationButton";
import { useFarmAssociationForm } from "./useFarmAssociationForm";

/** 文字欄位的文案 key(字面值)。 */
const TEXT_LABELS = {
  name: "farm.fields.name",
  address: "farm.fields.address",
  phone: "farm.fields.phone",
  note: "fields.note",
} as const;

type TextKey = keyof typeof TEXT_LABELS;

/**
 * 新增 / 編輯農會(隱藏頁 `dealers.farm-associations.create-page` / `edit-page`;Figma DE-14):
 * ①基本資料(名稱、地址、電話、狀態*、共用給)②備註。名稱同名只提醒、不擋(J6);編輯頁有 [刪除]
 * (被甲類綁定時 api 擋下,提示改停用)。
 */
export const FarmAssociationFormPage = ({
  module,
  routeParam,
}: ModulePageProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const tErrors = useTranslations("admin.lotteryDealers.errors");
  const { session } = useSession();
  const access = useDealersAccess();
  const isCreate = module.key === DEALERS_MODULE_KEYS.farmAssociationCreatePage;
  const query = useLotteryFarmAssociationQuery(
    session.client,
    { id: routeParam ?? "" },
    { enabled: !isCreate && routeParam !== null && routeParam !== undefined },
  );
  const association = query.data?.lotteryFarmAssociation.item ?? null;
  useRouteTabItemLabel(
    association === null
      ? undefined
      : farmAssociationNameOf(association, t("farm.unnamed")),
    "edit",
  );

  if (isCreate) {
    return <FarmAssociationFormBody association={null} access={access} />;
  }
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
  return (
    <FarmAssociationFormBody
      key={association.id}
      association={association}
      access={access}
    />
  );
};

/** 同名提醒(只提醒、不擋):沒有同名 → null。 */
const useSameNameText = (
  name: string,
  excludeId: string | undefined,
): string | null => {
  const t = useTranslations("admin.lotteryDealers.farm");
  const { session } = useSession();
  const trimmed = name.trim();
  const query = useLotteryFarmAssociationSameNamesQuery(
    session.client,
    { input: { name: trimmed, excludeId } },
    { enabled: trimmed !== "" },
  );
  const items = query.data?.lotteryFarmAssociationSameNames.items ?? [];
  if (trimmed === "" || items.length === 0) {
    return null;
  }
  return t("sameName", {
    names: items
      .map((item) =>
        item.phone == null
          ? item.name
          : t("sameNameItem", { name: item.name, phone: item.phone }),
      )
      .join("、"),
  });
};

const FarmAssociationFormBody = ({
  association,
  access,
}: {
  association: LotteryFarmAssociationFieldsFragment | null;
  access: DealersAccess;
}) => {
  const t = useTranslations("admin.lotteryDealers");
  const pageId =
    association === null
      ? SECTION_PAGE_IDS.farmAssociationCreate
      : SECTION_PAGE_IDS.farmAssociationEdit;
  const goToView = (id: string) => {
    if (access.routes.farmAssociationView === null) {
      access.goTo(access.routes.list);
    } else {
      access.goTo(access.routes.farmAssociationView, id);
    }
  };
  const form = useFarmAssociationForm(association, access, goToView);
  const { values, change, fieldErrors } = form;
  const sameNameText = useSameNameText(values.name, association?.id);
  const sameNameHint =
    sameNameText === null ? undefined : (
      <Typography component="span" variant="inherit" color="warning">
        {sameNameText}
      </Typography>
    );

  // 欄位錯了就在欄位正下方寫原因(REACT-18);頁面底部只放通用句
  const text = (key: TextKey, options: { multiline?: boolean } = {}) => (
    <TextField
      label={t(TEXT_LABELS[key])}
      value={values[key]}
      multiline={options.multiline}
      error={fieldErrors[key] !== undefined}
      helperText={
        fieldErrors[key] ?? (key === "name" ? sameNameHint : undefined)
      }
      size="small"
      fullWidth
      onChange={(event) => {
        change(key, event.target.value);
      }}
    />
  );

  return (
    <Box sx={{ flex: 1, minHeight: 0, overflow: "auto" }}>
      <Stack spacing={2} sx={{ pb: 2 }}>
        <Section
          pageId={pageId}
          sectionKey="basic"
          title={t("farm.sections.basic")}
        >
          <FieldGrid>
            {text("name")}
            {text("address")}
            {text("phone")}
            <SelectField<LotteryFarmAssociationStatus>
              label={t("farm.fields.status")}
              value={values.status}
              required
              size="small"
              fullWidth
              options={FARM_ASSOCIATION_STATUSES.map((status) => ({
                value: status,
                label: t(FARM_ASSOCIATION_STATUS_LABELS[status]),
              }))}
              onChange={(status) => {
                change("status", status);
              }}
            />
            {form.canShare && (
              <Box sx={{ gridColumn: "1 / -1" }}>
                <ShareOrgsField
                  label={t("fields.shareOrgs")}
                  size="small"
                  value={values.shareOrgs}
                  error={fieldErrors.shareOrgs !== undefined}
                  helperText={fieldErrors.shareOrgs}
                  onChange={(next) => {
                    change("shareOrgs", next);
                  }}
                />
              </Box>
            )}
          </FieldGrid>
        </Section>

        <Section pageId={pageId} sectionKey="note" title={t("sections.note")}>
          {text("note", { multiline: true })}
        </Section>

        {form.error !== null && <Alert severity="error">{form.error}</Alert>}

        <FormActions
          start={
            association?.abilities.canEdit === true ? (
              <DeleteFarmAssociationButton
                association={association}
                access={access}
              />
            ) : undefined
          }
          cancel={{
            label: t("actions.cancel"),
            onClick: () => {
              if (association === null) {
                access.goTo(access.routes.list);
              } else {
                goToView(association.id);
              }
            },
          }}
          submit={{
            label: t("actions.save"),
            disabled: form.isSubmitting,
            onClick: () => {
              void form.submit();
            },
          }}
        />
      </Stack>
    </Box>
  );
};
