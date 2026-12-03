import { useState } from "react";
import { useTranslations } from "use-intl";
import { z } from "zod";

import { Button } from "@repo/ui/button";
import { Card } from "@repo/ui/card";
import { Stack } from "@repo/ui/stack";

import {
  type PageTabItem,
  PageTabs,
} from "@/components/base/PageTabs/PageTabs";
import { AllocationsTable } from "@/components/project/lottery/AllocationsTable/AllocationsTable";
import { useUrlState } from "@/hooks/base/useUrlState";
import { LIST_PAGE_SHELL_SX } from "@/lib/base/list-page-layout";

import { GameStatsDialog } from "../GameStatsDialog/GameStatsDialog";
import { InventoryLookupDialog } from "../InventoryLookupDialog/InventoryLookupDialog";
import { InvestigationsTab } from "../InvestigationsTab/InvestigationsTab";
import { OpeningEntryButton } from "../OpeningEntryButton/OpeningEntryButton";
import { StockTab } from "../StockTab/StockTab";
import { useStockOrgId } from "../StockTab/stock-filters";
import { INVENTORY_TABS } from "../inventory-config";

/**
 * 庫存管理(`inventory`,規格 3.1 / 7.3 / 7.4 / 7.6;Figma IN-01 91:17、IN-05 91:1109、IN-06 91:1375):
 * 分頁 庫存 | 待查·遺失 | 預計要給本數(綁了模組就都看得到;本模組沒有 `view`)。
 * 右上 [查刮刮樂](IN-02):刷條碼或輸入背面編號,跳到那一本並標亮那一張;選的分店期初建檔進行中時多 [期初建檔](IN-01-3);
 * 庫存分頁多 [依遊戲統計](IN-07,D5:只在庫存分頁、[查刮刮樂] 右邊),統計庫存分頁選的分店。
 */

/** 目前分頁(同 `PageTabs` 的網址 key `tab`;沒帶 = 第一個分頁「庫存」)。 */
const tabSchema = z.string().default("");
export const InventoryPage = () => {
  const t = useTranslations("admin.lotteryInventory");
  const [isLookingUp, setLookingUp] = useState(false);
  const [isShowingStats, setShowingStats] = useState(false);
  const [tab] = useUrlState("tab", tabSchema);
  const isStockTab = tab === "" || tab === INVENTORY_TABS.stock;
  const stockOrgId = useStockOrgId();

  const items: PageTabItem[] = [
    {
      value: INVENTORY_TABS.stock,
      label: t("tabs.stock"),
      content: <StockTab />,
    },
    {
      value: INVENTORY_TABS.investigations,
      label: t("tabs.investigations"),
      content: <InvestigationsTab />,
    },
    {
      value: INVENTORY_TABS.allocations,
      label: t("tabs.allocations"),
      content: <AllocationsTable input={{}} rowsBy="stores" />,
    },
  ];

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
      <PageTabs
        aria-label={t("tabs.aria")}
        items={items}
        actions={
          <Stack direction="row" spacing={1}>
            <OpeningEntryButton />
            <Button
              variant="outlined"
              onClick={() => {
                setLookingUp(true);
              }}
            >
              {t("lookup.open")}
            </Button>
            {isStockTab ? (
              <Button
                variant="outlined"
                onClick={() => {
                  setShowingStats(true);
                }}
              >
                {t("gameStats.open")}
              </Button>
            ) : null}
          </Stack>
        }
      />
      {isLookingUp ? (
        <InventoryLookupDialog
          onClose={() => {
            setLookingUp(false);
          }}
        />
      ) : null}
      {isShowingStats ? (
        <GameStatsDialog
          orgId={stockOrgId}
          onClose={() => {
            setShowingStats(false);
          }}
        />
      ) : null}
    </Card>
  );
};
