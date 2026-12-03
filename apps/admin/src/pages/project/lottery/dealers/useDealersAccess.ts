import { useNavigate } from "react-router";

import { useMe } from "@/hooks/base/useMe";
import { usePermissions } from "@/hooks/base/usePermissions";
import { useRouteTabHref } from "@/hooks/base/useRouteTabHref";

import { DEALERS_MODULE_KEYS, DEALERS_PERMISSIONS } from "./dealers-keys";

/**
 * 經銷商管理各頁共用的「進得去哪、做得了什麼」(ADR-0011):
 * 路由一律從 `me.modules` 取(前端不寫死路徑);頁內按鈕看權限集。
 * 逐筆的 [編輯] 讀 api 給的 `item.abilities`,不在這裡。
 */
export const useDealersAccess = () => {
  const me = useMe();
  const { hasPermission } = usePermissions();
  const navigate = useNavigate();
  const tabHref = useRouteTabHref();
  const modules = me.data?.me.modules ?? [];
  const routeOf = (key: string): string | null =>
    modules.find((module) => module.key === key)?.route ?? null;

  const routes = {
    list: routeOf(DEALERS_MODULE_KEYS.list),
    view: routeOf(DEALERS_MODULE_KEYS.viewPage),
    create: routeOf(DEALERS_MODULE_KEYS.createPage),
    edit: routeOf(DEALERS_MODULE_KEYS.editPage),
    contactView: routeOf(DEALERS_MODULE_KEYS.contactViewPage),
    contactCreate: routeOf(DEALERS_MODULE_KEYS.contactCreatePage),
    contactEdit: routeOf(DEALERS_MODULE_KEYS.contactEditPage),
    wholesaleCustomerView: routeOf(
      DEALERS_MODULE_KEYS.wholesaleCustomerViewPage,
    ),
    wholesaleCustomerCreate: routeOf(
      DEALERS_MODULE_KEYS.wholesaleCustomerCreatePage,
    ),
    wholesaleCustomerEdit: routeOf(
      DEALERS_MODULE_KEYS.wholesaleCustomerEditPage,
    ),
    farmAssociationView: routeOf(DEALERS_MODULE_KEYS.farmAssociationViewPage),
    farmAssociationCreate: routeOf(
      DEALERS_MODULE_KEYS.farmAssociationCreatePage,
    ),
    farmAssociationEdit: routeOf(DEALERS_MODULE_KEYS.farmAssociationEditPage),
  };

  /** 到某一頁(帶 id = 詳情 / 編輯);沒綁那一頁的模組 → 不動。回列表帶回列表頁籤記下的條件。 */
  const goTo = (route: string | null, id?: string) => {
    if (route === null) {
      return;
    }
    void navigate(id === undefined ? tabHref(route) : `${route}/${id}`);
  };

  return {
    routes,
    goTo,
    has: hasPermission,
    /** 關係人分頁:綁了 `dealers.contacts` 才看得到 */
    hasContacts: modules.some(
      (module) => module.key === DEALERS_MODULE_KEYS.contacts,
    ),
    /** 批售客戶分頁:綁了 `dealers.wholesale-customers` 才看得到 */
    hasWholesaleCustomers: modules.some(
      (module) => module.key === DEALERS_MODULE_KEYS.wholesaleCustomers,
    ),
    /**
     * 農會分頁:綁了 `dealers.farm-associations` 才看得到;甲類的農會挑選器、甲類清單的農會篩選也要它
     * (要讀得到農會清單)
     */
    hasFarmAssociations: modules.some(
      (module) => module.key === DEALERS_MODULE_KEYS.farmAssociations,
    ),
    /** 經銷商的「基本資訊」(個資,欄位級):看得到、搜得到身分證字號、填得了 */
    canSeePersonalInfo: hasPermission(DEALERS_PERMISSIONS.showPersonalInfo),
    /** 關係人的「聯絡資訊」(個資,欄位級):看得到、搜得到手機與身分證字號、填得了 */
    canSeeContactInfo: hasPermission(
      DEALERS_PERMISSIONS.contactsShowContactInfo,
    ),
    // 身分證字號必填、在個資區塊裡:沒有個資權限就新增不了(按鈕不顯示)
    canCreateDealer:
      routes.create !== null &&
      hasPermission(DEALERS_PERMISSIONS.create) &&
      hasPermission(DEALERS_PERMISSIONS.showPersonalInfo),
    canCreateContact:
      routes.contactCreate !== null &&
      hasPermission(DEALERS_PERMISSIONS.contactsCreate) &&
      hasPermission(DEALERS_PERMISSIONS.contactsShowContactInfo),
    canCreateWholesaleCustomer:
      routes.wholesaleCustomerCreate !== null &&
      hasPermission(DEALERS_PERMISSIONS.wholesaleCustomersCreate),
    canCreateFarmAssociation:
      routes.farmAssociationCreate !== null &&
      hasPermission(DEALERS_PERMISSIONS.farmAssociationsCreate),
    canEditContact: hasPermission(DEALERS_PERMISSIONS.contactsEdit),
  };
};

export type DealersAccess = ReturnType<typeof useDealersAccess>;
