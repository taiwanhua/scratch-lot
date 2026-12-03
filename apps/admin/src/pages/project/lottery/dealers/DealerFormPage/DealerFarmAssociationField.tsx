import { useTranslations } from "use-intl";

import { FarmAssociationPicker } from "../pickers/FarmAssociationPicker";
import type { DealerForm } from "./useDealerForm";

/**
 * 甲類的「農會」欄(選填;Figma DE-03-2):只在讀得到農會清單時顯示(綁了 `dealers.farm-associations`),
 * 否則不顯示也不送(原本綁的不動)。乙類沒有這一欄。
 */
export const DealerFarmAssociationField = ({ form }: { form: DealerForm }) => {
  const t = useTranslations("admin.lotteryDealers");
  if (!form.canPickFarmAssociation) {
    return null;
  }
  const error = form.fieldErrors.farmAssociation;
  return (
    <FarmAssociationPicker
      label={t("fields.farmAssociationId")}
      value={form.values.farmAssociation}
      error={error !== undefined}
      helperText={error ?? t("form.farmAssociationHint")}
      onChange={(next) => {
        form.change("farmAssociation", next);
      }}
    />
  );
};
