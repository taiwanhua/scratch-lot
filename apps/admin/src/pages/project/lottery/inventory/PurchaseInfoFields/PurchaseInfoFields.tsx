import { useTranslations } from "use-intl";

import { DEFAULT_TENANT_TIMEZONE } from "@repo/domain/form";
import { useLotteryOpeningDealerOptionsQuery } from "@repo/graphql";
import { DatePicker } from "@repo/ui/date-picker";
import { SelectField } from "@repo/ui/select-field";
import { Stack } from "@repo/ui/stack";

import { useSession } from "@/hooks/base/useSession";
import { useTenantTimezone } from "@/hooks/base/useTenantTimezone";
import { localDayTextOf } from "@/lib/base/form-engine/local-day";

/** 批購甲類 id(空字串 = 沒填)、批購日 `YYYY-MM-DD`(空字串 = 沒填)。 */
export interface PurchaseInfoValue {
  dealerId: string;
  purchasedAt: string;
}

export interface PurchaseInfoFieldsProps {
  value: PurchaseInfoValue;
  onChange: (value: PurchaseInfoValue) => void;
  /**
   * 本上原本的甲類(編輯批購資料):不在選項裡(看不到的甲類)時仍列出來,名稱空白顯示「(看不到)」,
   * 沿用它照樣存得進去(api 允許不變的甲類)
   */
  current?: { id: string; name: string } | null;
  /** 欄位錯誤(api `fields`) */
  errors?: { dealer?: string | null; purchasedAt?: string | null };
}

/** 「沒填」的選項值。 */
const NONE = "";

/**
 * 期初建檔的批購甲類、批購日(期初建檔規格 5.3;Figma OP-02c-2 1068:22820、IN-04-6 1068:24089):
 * 都是選填;甲類選項 = 操作者看得到的甲類(`lotteryOpeningDealerOptions`),批購日不能晚於今天(租戶時區)。
 * 期初建檔第 ③ 步與 [編輯批購資料] 共用。
 */
export const PurchaseInfoFields = ({
  value,
  onChange,
  current = null,
  errors = {},
}: PurchaseInfoFieldsProps) => {
  const t = useTranslations("admin.lotteryInventory.purchaseInfo");
  const { session } = useSession();
  const timezone = useTenantTimezone() ?? DEFAULT_TENANT_TIMEZONE;
  const query = useLotteryOpeningDealerOptionsQuery(session.client);
  const options = query.data?.lotteryOpeningDealerOptions ?? [];
  const keepCurrent =
    current !== null && !options.some((option) => option.id === current.id);
  const today = localDayTextOf(new Date(), timezone) ?? undefined;

  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
      <SelectField
        label={t("dealer")}
        size="small"
        value={value.dealerId}
        displayEmpty
        options={[
          { value: NONE, label: t("none") },
          ...(keepCurrent
            ? [{ value: current.id, label: current.name || t("hiddenName") }]
            : []),
          ...options.map((option) => ({
            value: option.id,
            label: option.name,
          })),
        ]}
        onChange={(dealerId: string) => {
          onChange({ ...value, dealerId });
        }}
        error={Boolean(errors.dealer)}
        helperText={errors.dealer ?? undefined}
        sx={{ minWidth: 220, flex: 1 }}
      />
      <DatePicker
        label={t("purchasedAt")}
        size="small"
        value={value.purchasedAt === "" ? null : value.purchasedAt}
        maxDate={today}
        onChange={(next) => {
          onChange({ ...value, purchasedAt: next ?? "" });
        }}
        error={Boolean(errors.purchasedAt)}
        helperText={errors.purchasedAt ?? undefined}
      />
    </Stack>
  );
};
