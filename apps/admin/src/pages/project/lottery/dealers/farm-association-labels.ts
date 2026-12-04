import { LotteryFarmAssociationStatus } from "@repo/graphql";
import type { TagTone } from "@repo/ui/tag";

/** 狀態 → 文案 key(`admin.lotteryDealers` 底下;字面值,死鍵掃描看得到)與標籤色。 */
export const FARM_ASSOCIATION_STATUS_LABELS: Record<
  LotteryFarmAssociationStatus,
  string
> = {
  [LotteryFarmAssociationStatus.Active]: "farm.statuses.active",
  [LotteryFarmAssociationStatus.Inactive]: "farm.statuses.inactive",
};

export const FARM_ASSOCIATION_STATUS_TONES: Record<
  LotteryFarmAssociationStatus,
  TagTone
> = {
  [LotteryFarmAssociationStatus.Active]: "success",
  [LotteryFarmAssociationStatus.Inactive]: "grey",
};

export const FARM_ASSOCIATION_STATUSES: readonly LotteryFarmAssociationStatus[] =
  [LotteryFarmAssociationStatus.Active, LotteryFarmAssociationStatus.Inactive];

/**
 * 農會的顯示名稱:名稱是選填,沒填時用電話、再沒有用地址,都沒有用「未命名」(`unnamed` 由呼叫端給已翻好的字)。
 */
export const farmAssociationNameOf = (
  association: {
    name?: string | null;
    phone?: string | null;
    address?: string | null;
  },
  unnamed: string,
): string =>
  association.name ?? association.phone ?? association.address ?? unnamed;
