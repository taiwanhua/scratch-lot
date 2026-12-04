import { useState } from "react";
import { useTranslations } from "use-intl";

import { FARM_ASSOCIATION_TEXT_LIMITS } from "@repo/domain/project/lottery";
import {
  type LotteryFarmAssociationFieldsFragment,
  LotteryFarmAssociationStatus,
  useCreateLotteryFarmAssociationMutation,
  useUpdateLotteryFarmAssociationMutation,
} from "@repo/graphql";

import type { ShareOrgValue } from "@/components/base/ShareOrgsField/ShareOrgsField";
import { useMutationFeedback } from "@/hooks/base/useMutationFeedback";
import { useSession } from "@/hooks/base/useSession";
import {
  type FieldErrorTexts,
  fieldErrorTextsOf,
  formErrorSummary,
  withoutFieldError,
} from "@/lib/base/field-errors";

import {
  type DealersError,
  dealersErrorKey,
  dealersErrorOf,
} from "../dealers-error";
import { DEALERS_PERMISSIONS } from "../dealers-keys";
import type { DealersAccess } from "../useDealersAccess";
import { useInvalidateDealers } from "../useInvalidateDealers";

export interface FarmAssociationFormValues {
  name: string;
  address: string;
  phone: string;
  status: LotteryFarmAssociationStatus;
  note: string;
  shareOrgs: ShareOrgValue[];
}

export type FarmAssociationFormKey = keyof FarmAssociationFormValues;

const KEYS: readonly FarmAssociationFormKey[] = [
  "name",
  "address",
  "phone",
  "status",
  "note",
  "shareOrgs",
];

const max = (value: number) => ({ max: String(value) });

/** 每一欄的格式要求(REACT-18;key 寫成字面值,死鍵掃描看得到)。 */
const FORMAT_TEXTS: Record<
  FarmAssociationFormKey,
  [string, Record<string, string>?]
> = {
  name: ["form.fieldErrors.maxLength", max(FARM_ASSOCIATION_TEXT_LIMITS.name)],
  address: [
    "form.fieldErrors.maxLength",
    max(FARM_ASSOCIATION_TEXT_LIMITS.address),
  ],
  phone: ["form.fieldErrors.digits", max(FARM_ASSOCIATION_TEXT_LIMITS.phone)],
  status: ["form.fieldErrors.choose"],
  note: ["form.fieldErrors.maxLength", max(FARM_ASSOCIATION_TEXT_LIMITS.note)],
  shareOrgs: ["form.fieldErrors.choose"],
};

const initialValues = (
  association: LotteryFarmAssociationFieldsFragment | null,
): FarmAssociationFormValues => ({
  name: association?.name ?? "",
  address: association?.address ?? "",
  phone: association?.phone ?? "",
  status: association?.status ?? LotteryFarmAssociationStatus.Active,
  note: association?.note ?? "",
  shareOrgs: (association?.shareOrgs ?? []).map((entry) => ({
    orgId: entry.orgId,
    includeDescendants: entry.includeDescendants,
  })),
});

/** 文字欄位全部選填:清空 = `null`。 */
const valueForInput = (
  key: FarmAssociationFormKey,
  values: FarmAssociationFormValues,
): unknown => {
  const value = values[key];
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
};

/** 新增 / 編輯農會的表單狀態與送出(同批售客戶)。編輯只送動過的欄位。 */
export const useFarmAssociationForm = (
  association: LotteryFarmAssociationFieldsFragment | null,
  access: DealersAccess,
  onSaved: (id: string) => void,
) => {
  const t = useTranslations("admin.lotteryDealers");
  const tErrors = useTranslations("admin.lotteryDealers.errors");
  const { session } = useSession();
  const invalidate = useInvalidateDealers();
  const [values, setValues] = useState(() => initialValues(association));
  const [touched, setTouched] = useState<ReadonlySet<FarmAssociationFormKey>>(
    () => new Set(),
  );
  const [fieldErrors, setFieldErrors] = useState<
    FieldErrorTexts<FarmAssociationFormKey>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const create = useCreateLotteryFarmAssociationMutation(session.client);
  const update = useUpdateLotteryFarmAssociationMutation(session.client);
  // 共用給:新增問權限集、編輯讀 api 算好的 abilities(同經銷商)
  const canShare =
    association === null
      ? access.has(DEALERS_PERMISSIONS.farmAssociationsEdit)
      : association.abilities.canEdit;

  const errorTextsOf = (parsed: DealersError) => {
    const texts = fieldErrorTextsOf(parsed.fields ?? [], KEYS, (field) =>
      parsed.reason === undefined
        ? t(...FORMAT_TEXTS[field])
        : tErrors(dealersErrorKey(parsed)),
    );
    return {
      texts,
      summary: formErrorSummary(
        texts,
        tErrors(parsed.code),
        tErrors(dealersErrorKey(parsed)),
      ),
    };
  };
  const feedback = useMutationFeedback({
    success:
      association === null
        ? t("farm.feedback.createSuccess")
        : t("feedback.updateSuccess"),
    error: (failure) => errorTextsOf(dealersErrorOf(failure)).summary,
  });

  const change = <Key extends FarmAssociationFormKey>(
    key: Key,
    value: FarmAssociationFormValues[Key],
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
    setTouched((current) => new Set([...current, key]));
    setFieldErrors((current) => withoutFieldError(current, key));
  };

  const inputOf = (keys: readonly FarmAssociationFormKey[]) =>
    Object.fromEntries(
      keys
        .filter((key) => key !== "shareOrgs" || canShare)
        .map((key) => [key, valueForInput(key, values)]),
    );

  const submit = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      let id: string;
      if (association === null) {
        const data = await create.mutateAsync({ input: inputOf(KEYS) });
        id = data.createLotteryFarmAssociation.item.id;
      } else {
        const data = await update.mutateAsync({
          input: {
            ...inputOf(KEYS.filter((key) => touched.has(key))),
            id: association.id,
          },
        });
        id = data.updateLotteryFarmAssociation.item.id;
      }
      feedback.onSuccess();
      await invalidate();
      onSaved(id);
    } catch (error_) {
      const { texts, summary } = errorTextsOf(dealersErrorOf(error_));
      setFieldErrors(texts);
      setError(summary);
      feedback.onError(error_);
    } finally {
      setIsSubmitting(false);
    }
  };

  return { values, change, canShare, fieldErrors, error, isSubmitting, submit };
};
