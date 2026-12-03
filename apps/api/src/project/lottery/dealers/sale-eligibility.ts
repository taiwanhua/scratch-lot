import type { Types } from "mongoose";

import type { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import type { LotteryRelationshipsRepository } from "../../database/lottery-dealers/lottery-dealers.repository";

/** 分店 → 乙類(對應分店,一對一)。 */
const ORG_DEALER = "org_lottery_dealer";
/** 甲類 → 乙類(共同銷售處所)。 */
const DEALER_DEALER = "lottery_dealer_lottery_dealer";

/**
 * 合格銷售要的關係(詞彙表「合格銷售」;庫存列表、看板卡片共用):這些分店各自對應的乙類的共同銷售人(甲類 id)。
 * 分店沒有對應乙類 → 不在回傳的 Map 裡(= 不確定)。
 *
 * 關聯表照操作者範圍讀不到(甲類預設不共用,店長通常看不到;E1),所以以**租戶邊界**讀,而且**只讀關聯的 id**、
 * 不讀經銷商本身:看不到甲類照樣判斷得出合格,不露出姓名以外的資料;不看經銷商狀態(E4)。
 * 走 `(tenantId, type, firstId…)` 與 `(tenantId, type, secondId)` 兩個既有索引。
 */
export async function coSellersOfStores(
  relationships: LotteryRelationshipsRepository,
  orgs: OrgsRepository,
  operator: OperatorContext,
  tenantId: Types.ObjectId | null,
  storeIds: readonly Types.ObjectId[],
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  if (tenantId === null || storeIds.length === 0) {
    return result;
  }
  const reader = await tenantBoundaryContext(orgs, operator, tenantId);
  const mapped = await relationships.findMany(
    reader,
    { tenantId, type: ORG_DEALER, firstId: { $in: [...storeIds] } },
    { select: "firstId secondId" },
  );
  if (mapped.length === 0) {
    return result;
  }
  const coSales = await relationships.findMany(
    reader,
    {
      tenantId,
      type: DEALER_DEALER,
      secondId: { $in: mapped.map((row) => row.secondId) },
    },
    { select: "firstId secondId" },
  );
  const coSellersOfB = new Map<string, Set<string>>();
  for (const row of coSales) {
    const key = String(row.secondId);
    const set = coSellersOfB.get(key) ?? new Set<string>();
    set.add(String(row.firstId));
    coSellersOfB.set(key, set);
  }
  for (const row of mapped) {
    result.set(
      String(row.firstId),
      coSellersOfB.get(String(row.secondId)) ?? new Set<string>(),
    );
  }
  return result;
}
