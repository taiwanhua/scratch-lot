import { useState } from "react";
import { useTranslations } from "use-intl";

import {
  LotteryFarmAssociationStatus,
  useLotteryFarmAssociationsQuery,
} from "@repo/graphql";
import { Autocomplete } from "@repo/ui/autocomplete";

import { useSession } from "@/hooks/base/useSession";

import { farmAssociationNameOf } from "../farm-association-labels";

/** 甲類上的農會(經銷商的 `farmAssociation`)。 */
export interface FarmAssociationOption {
  id: string;
  name?: string | null;
  phone?: string | null;
  status: LotteryFarmAssociationStatus;
}

export interface FarmAssociationPickerProps {
  label: string;
  value: FarmAssociationOption | null;
  onChange: (value: FarmAssociationOption | null) => void;
  error?: boolean;
  helperText?: string;
}

/**
 * 農會挑選器(甲類,選填;Figma DE-03-2):只列出啟用中的農會(停用後不能再新選);
 * 原本綁的已停用時照樣顯示在欄位上。選項文字「名稱 · 電話」(名稱可以重複,靠電話分辨)。
 */
export const FarmAssociationPicker = ({
  label,
  value,
  onChange,
  error,
  helperText,
}: FarmAssociationPickerProps) => {
  const t = useTranslations("admin.lotteryDealers");
  const { session } = useSession();
  const [keyword, setKeyword] = useState("");
  const query = useLotteryFarmAssociationsQuery(session.client, {
    input: {
      status: LotteryFarmAssociationStatus.Active,
      keyword: keyword === "" ? null : keyword,
      pageSize: 50,
    },
  });
  const candidates: FarmAssociationOption[] = (
    query.data?.lotteryFarmAssociations.items ?? []
  ).map((item) => ({
    id: item.id,
    name: item.name,
    phone: item.phone,
    status: item.status,
  }));
  const options =
    value === null || candidates.some((option) => option.id === value.id)
      ? candidates
      : [value, ...candidates];
  const labelOf = (option: FarmAssociationOption) => {
    const name = farmAssociationNameOf(option, t("farm.unnamed"));
    return option.name != null && option.phone != null
      ? `${name} · ${option.phone}`
      : name;
  };
  return (
    <Autocomplete
      label={label}
      options={options}
      value={value}
      onChange={onChange}
      onInputChange={setKeyword}
      getOptionLabel={labelOf}
      getOptionKey={(option) => option.id}
      loading={query.isLoading}
      loadingText={t("common.loading")}
      noOptionsText={t("common.empty")}
      error={error}
      helperText={helperText}
      size="small"
      fullWidth
    />
  );
};
