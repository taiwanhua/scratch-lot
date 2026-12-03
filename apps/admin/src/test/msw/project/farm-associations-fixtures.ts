import {
  type LotteryFarmAssociationFieldsFragment,
  LotteryFarmAssociationStatus,
  ModuleSidebarType,
} from "@repo/graphql";

import type { TestModule } from "../auth-handlers";
import { node, systemInfo } from "./dealers-fixtures";

/** 農會分頁(經銷商管理)的測試 / mock 夾具。 */
export const FARM_ASSOCIATION_TEST_ROUTES = {
  viewPage: "/dealers/farm-association-view-page",
  createPage: "/dealers/farm-association-create-page",
  editPage: "/dealers/farm-association-edit-page",
} as const;

export const FARM_ASSOCIATION_PERMISSIONS = [
  "dealers.farm-associations.create",
  "dealers.farm-associations.edit",
];

/** `me.modules`:農會是掛在經銷商管理下的權限容器(接在 `dealersModules` 後面)。 */
export const farmAssociationModules = (
  permissions: readonly string[] = FARM_ASSOCIATION_PERMISSIONS,
): TestModule[] => {
  const hidden = ModuleSidebarType.Hidden;
  return [
    node(
      "m-farm",
      "dealers.farm-associations",
      "農會",
      "m-dealers",
      hidden,
      6,
      null,
      permissions,
    ),
    node(
      "m-farm-view",
      "dealers.farm-associations.view-page",
      "農會詳情",
      "m-farm",
      hidden,
      1,
      FARM_ASSOCIATION_TEST_ROUTES.viewPage,
      [],
    ),
    node(
      "m-farm-create",
      "dealers.farm-associations.create-page",
      "新增農會",
      "m-farm",
      hidden,
      2,
      FARM_ASSOCIATION_TEST_ROUTES.createPage,
      [],
    ),
    node(
      "m-farm-edit",
      "dealers.farm-associations.edit-page",
      "編輯農會",
      "m-farm",
      hidden,
      3,
      FARM_ASSOCIATION_TEST_ROUTES.editPage,
      [],
    ),
  ];
};

const farmAssociationBase = {
  __typename: "LotteryFarmAssociation" as const,
  name: null,
  address: null,
  phone: null,
  note: null,
  status: LotteryFarmAssociationStatus.Active,
  boundDealerCount: 0,
  ...systemInfo,
  shareOrgs: [],
  isShared: false,
  abilities: {
    __typename: "LotteryFarmAssociationAbilities" as const,
    canEdit: true,
  },
};

/** 農會(Figma DE-12 的示範資料);三重區農會被甲類「陳志明」綁定、刪除會被擋。 */
export const farmAssociationFixtures: LotteryFarmAssociationFieldsFragment[] = [
  {
    ...farmAssociationBase,
    id: "farm-1",
    name: "三重區農會",
    address: "新北市三重區正義北路 1 號",
    phone: "0229812345",
    note: "每季初統一送件",
    boundDealerCount: 1,
  },
  {
    ...farmAssociationBase,
    id: "farm-2",
    name: "蘆洲區農會",
    phone: "0222812345",
  },
  {
    ...farmAssociationBase,
    id: "farm-3",
    name: "五股區農會",
    status: LotteryFarmAssociationStatus.Inactive,
  },
];

/** 經銷商上的農會參照(`LotteryDealer.farmAssociation`)。 */
export const farmAssociationRefOf = (
  association: LotteryFarmAssociationFieldsFragment,
) => ({
  __typename: "LotteryFarmAssociationRef" as const,
  id: association.id,
  name: association.name,
  phone: association.phone,
  status: association.status,
});
