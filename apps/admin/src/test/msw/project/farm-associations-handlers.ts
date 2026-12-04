import { HttpResponse } from "msw";

import type {
  CreateLotteryFarmAssociationMutationVariables,
  DeleteLotteryFarmAssociationMutationVariables,
  LotteryFarmAssociationFieldsFragment,
  LotteryFarmAssociationSameNamesQueryVariables,
  LotteryFarmAssociationsQueryVariables,
  UpdateLotteryFarmAssociationMutationVariables,
} from "@repo/graphql";

import { api } from "../server";
import { type DealersWorld, businessError } from "./dealers-handlers";
import { farmAssociationFixtures } from "./farm-associations-fixtures";

export interface FarmAssociationsWorld {
  handlers: DealersWorld["handlers"];
  /** 各 mutation 收到的 input(依序) */
  inputs: {
    create: CreateLotteryFarmAssociationMutationVariables["input"][];
    update: UpdateLotteryFarmAssociationMutationVariables["input"][];
    delete: DeleteLotteryFarmAssociationMutationVariables["input"][];
  };
  /** 清單查詢收到的 input(驗篩選有送到 api) */
  listInputs: LotteryFarmAssociationsQueryVariables["input"][];
}

const includes = (value: string | null | undefined, keyword: string) =>
  (value ?? "").includes(keyword);

/**
 * 農會的假 api(規則照 `docs/modules/project/dealers.md`):有狀態;被甲類綁定
 * (`boundDealerCount > 0`)的刪除會被擋。
 */
export const farmAssociationsWorld = (
  associations: LotteryFarmAssociationFieldsFragment[] = farmAssociationFixtures,
): FarmAssociationsWorld => {
  let state = associations.map((association) => ({ ...association }));
  const inputs: FarmAssociationsWorld["inputs"] = {
    create: [],
    update: [],
    delete: [],
  };
  const listInputs: FarmAssociationsWorld["listInputs"] = [];
  let sequence = 0;

  const handlers: FarmAssociationsWorld["handlers"] = [
    api.query("LotteryFarmAssociations", ({ variables }) => {
      const { input } = variables as LotteryFarmAssociationsQueryVariables;
      listInputs.push(input);
      const keyword = input.keyword?.trim() ?? "";
      const items = state.filter(
        (association) =>
          (input.status == null || association.status === input.status) &&
          (keyword === "" ||
            includes(association.name, keyword) ||
            includes(association.address, keyword) ||
            includes(association.phone, keyword)),
      );
      return HttpResponse.json({
        data: {
          lotteryFarmAssociations: {
            items,
            totalCount: items.length,
            page: input.page ?? 1,
            pageSize: input.pageSize ?? 20,
          },
        },
      });
    }),
    api.query("LotteryFarmAssociation", ({ variables }) => {
      const association = state.find(
        (item) => item.id === (variables as { id: string }).id,
      );
      return association === undefined
        ? businessError({ code: "NOT_FOUND" })
        : HttpResponse.json({
            data: { lotteryFarmAssociation: { item: association } },
          });
    }),
    api.query("LotteryFarmAssociationSameNames", ({ variables }) => {
      const { input } =
        variables as LotteryFarmAssociationSameNamesQueryVariables;
      const items = state
        .filter(
          (association) =>
            association.name === input.name &&
            association.id !== input.excludeId,
        )
        .map(({ id, name, phone }) => ({ id, name, phone }));
      return HttpResponse.json({
        data: {
          lotteryFarmAssociationSameNames: { items, totalCount: items.length },
        },
      });
    }),
    api.mutation("CreateLotteryFarmAssociation", ({ variables }) => {
      const { input } =
        variables as CreateLotteryFarmAssociationMutationVariables;
      inputs.create.push(input);
      sequence += 1;
      const template = farmAssociationFixtures[0];
      const created: LotteryFarmAssociationFieldsFragment = {
        ...template,
        id: `farm-new-${String(sequence)}`,
        name: input.name ?? null,
        address: input.address ?? null,
        phone: input.phone ?? null,
        status: input.status ?? template.status,
        note: input.note ?? null,
        boundDealerCount: 0,
      };
      state.push(created);
      return HttpResponse.json({
        data: { createLotteryFarmAssociation: { item: created } },
      });
    }),
    api.mutation("UpdateLotteryFarmAssociation", ({ variables }) => {
      const { input } =
        variables as UpdateLotteryFarmAssociationMutationVariables;
      inputs.update.push(input);
      const current = state.find((item) => item.id === input.id);
      if (current === undefined) {
        return businessError({ code: "NOT_FOUND" });
      }
      const updated: LotteryFarmAssociationFieldsFragment = {
        ...current,
        ...(input.status == null ? {} : { status: input.status }),
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.note === undefined ? {} : { note: input.note }),
      };
      state[state.indexOf(current)] = updated;
      return HttpResponse.json({
        data: { updateLotteryFarmAssociation: { item: updated } },
      });
    }),
    api.mutation("DeleteLotteryFarmAssociation", ({ variables }) => {
      const { input } =
        variables as DeleteLotteryFarmAssociationMutationVariables;
      inputs.delete.push(input);
      const current = state.find((item) => item.id === input.id);
      if (current !== undefined && current.boundDealerCount > 0) {
        return businessError({
          code: "VALIDATION_FAILED",
          reason: "FARM_ASSOCIATION_IN_USE",
          fields: ["id"],
        });
      }
      state = state.filter((item) => item !== current);
      return HttpResponse.json({
        data: {
          deleteLotteryFarmAssociation: { success: true, deletedId: input.id },
        },
      });
    }),
  ];

  return { handlers, inputs, listInputs };
};
