import { useState } from "react";
import { useTranslations } from "use-intl";
import { z } from "zod";

import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";

import {
  type PageTabItem,
  PageTabs,
} from "@/components/base/PageTabs/PageTabs";
import { useUrlState } from "@/hooks/base/useUrlState";
import { LIST_PAGE_SHELL_SX } from "@/lib/base/list-page-layout";

import { BankAccountsTab } from "../BankAccountsTab/BankAccountsTab";
import { CashLedgerTab } from "../CashLedgerTab/CashLedgerTab";
import { CustomerAdvancesTab } from "../CustomerAdvancesTab/CustomerAdvancesTab";
import { OutstandingTab } from "../OutstandingTab/OutstandingTab";
import { PeriodCloseTab } from "../PeriodCloseTab/PeriodCloseTab";
import { UnredeemedPrizesTab } from "../UnredeemedPrizesTab/UnredeemedPrizesTab";
import { ACCOUNTS_PERMISSIONS, ACCOUNTS_TABS } from "../accounts-config";
import { useAccountsAccess } from "../useAccountsAccess";

/** 與 `PageTabs` 同一個 `?tab=`(只讀,決定右上角有沒有 [+ 新增帳戶])。 */
const tabSchema = z.string().default("");

/**
 * 帳戶管理(`accounts`,規格 3.1 / 10;Figma AC-01 93:17、AC-04 93:834、AC-05 93:1143、AC-06 93:1417):
 * 分頁 銀行帳戶 | 即時現金帳 | 待結清款項 | 客戶代墊款 | 銀未兌 | 關帳(前五個各要一條 `view-*` 權限,關帳要 `close-period`;
 * 客戶代墊款 Figma AC-08、銀未兌 AC-10)。右上 [+ 新增帳戶] 只在銀行帳戶分頁、且有 `create-bank-account` 時出現;
 * [+ 新增客戶帳戶] 只在客戶代墊款分頁、且有 `edit-customer-advance-account` 時出現;
 * [+ 登記銀未兌] 只在銀未兌分頁、且有 `record-unredeemed-prize` 時出現。
 */
export const AccountsPage = () => {
  const t = useTranslations("admin.lotteryAccounts");
  const access = useAccountsAccess();
  const [tab] = useUrlState("tab", tabSchema);
  const [isCreating, setCreating] = useState(false);

  const items: PageTabItem[] = [
    {
      value: ACCOUNTS_TABS.bankAccounts,
      label: t("tabs.bankAccounts"),
      permission: ACCOUNTS_PERMISSIONS.viewBankAccounts,
      content: (
        <BankAccountsTab
          isCreating={isCreating}
          onCloseCreate={() => {
            setCreating(false);
          }}
        />
      ),
    },
    {
      value: ACCOUNTS_TABS.cash,
      label: t("tabs.cash"),
      permission: ACCOUNTS_PERMISSIONS.viewCash,
      content: <CashLedgerTab />,
    },
    {
      value: ACCOUNTS_TABS.outstanding,
      label: t("tabs.outstanding"),
      permission: ACCOUNTS_PERMISSIONS.viewOutstanding,
      content: <OutstandingTab />,
    },
    {
      value: ACCOUNTS_TABS.customerAdvances,
      label: t("tabs.customerAdvances"),
      permission: ACCOUNTS_PERMISSIONS.viewCustomerAdvances,
      content: (
        <CustomerAdvancesTab
          isCreating={isCreating}
          onCloseCreate={() => {
            setCreating(false);
          }}
        />
      ),
    },
    {
      value: ACCOUNTS_TABS.unredeemedPrizes,
      label: t("tabs.unredeemedPrizes"),
      permission: ACCOUNTS_PERMISSIONS.viewUnredeemedPrizes,
      content: (
        <UnredeemedPrizesTab
          isCreating={isCreating}
          onCloseCreate={() => {
            setCreating(false);
          }}
        />
      ),
    },
    {
      value: ACCOUNTS_TABS.close,
      label: t("tabs.close"),
      permission: ACCOUNTS_PERMISSIONS.closePeriod,
      content: <PeriodCloseTab />,
    },
  ];
  const canSee: Record<string, boolean> = {
    [ACCOUNTS_TABS.bankAccounts]: access.canViewBankAccounts,
    [ACCOUNTS_TABS.cash]: access.canViewCash,
    [ACCOUNTS_TABS.outstanding]: access.canViewOutstanding,
    [ACCOUNTS_TABS.customerAdvances]: access.canViewCustomerAdvances,
    [ACCOUNTS_TABS.unredeemedPrizes]: access.canViewUnredeemedPrizes,
    [ACCOUNTS_TABS.close]: access.canClosePeriod,
  };
  const visible = items.filter((item) => canSee[item.value] ?? false);
  const currentTab =
    visible.find((item) => item.value === tab)?.value ?? visible[0]?.value;
  const createLabel =
    currentTab === ACCOUNTS_TABS.bankAccounts && access.canCreateAccount
      ? t("bankAccounts.new")
      : null;
  const customerLabel =
    currentTab === ACCOUNTS_TABS.customerAdvances &&
    access.canEditCustomerAdvance
      ? t("customerAdvances.new")
      : null;
  const prizeLabel =
    currentTab === ACCOUNTS_TABS.unredeemedPrizes &&
    access.canRecordUnredeemedPrize
      ? t("unredeemedPrizes.new")
      : null;
  const actionLabel = createLabel ?? customerLabel ?? prizeLabel;
  const action =
    actionLabel === null ? null : (
      <Button
        onClick={() => {
          setCreating(true);
        }}
      >
        {actionLabel}
      </Button>
    );

  return (
    // 列表分頁的分頁殼(STYLE-08):平板以上且視窗夠高時釘高、表格在卡片裡捲(表頭固定);手機寬與矮視窗不釘高,整頁捲
    <Card
      sx={[
        LIST_PAGE_SHELL_SX,
        {
          display: "flex",
          flexDirection: "column",
          px: { xs: 2, sm: 3 },
          py: 2,
        },
      ]}
    >
      <PageTabs aria-label={t("tabs.aria")} items={items} actions={action} />
    </Card>
  );
};
