import { Injectable } from "@nestjs/common";
import type { Types } from "mongoose";

import { FARM_ASSOCIATION_TEXT_LIMITS } from "@repo/domain/project/lottery";

import { AuditService } from "../../../audit/audit.service";
import { authError } from "../../../auth/auth-error";
import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { normalizeShareOrgs } from "../../../database/share-orgs";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { TransactionService } from "../../../database/transaction";
import { toShareOrgModels } from "../../../sharing/share-org.model";
import {
  LotteryDealersRepository,
  type LotteryFarmAssociationDocument,
  LotteryFarmAssociationsRepository,
} from "../../database/lottery-dealers/lottery-dealers.repository";
import type { FarmAssociationStatus } from "../../database/lottery-dealers/lottery-farm-association.schema";
import {
  AUDIT_ACTIONS,
  AUDIT_TARGETS,
  DEALERS_FARM_ASSOCIATIONS_KEY,
  DEALERS_PERMISSIONS,
} from "./dealer-keys";
import { toObjectId } from "./dealer-links.service";
import { userRefOf } from "./dealer-mapper";
import { FieldErrors, trimToNull } from "./dealer-validation";
import { DealerViewService } from "./dealer-view.service";
import { DealersAccess, type DealersGrant } from "./dealers-access";
import {
  DEALER_REASONS,
  notFoundError,
  validationError,
} from "./dealers-error";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./dto/lottery-dealer.input";
import type {
  CreateLotteryFarmAssociationInput,
  LotteryFarmAssociationSameNamesInput,
  LotteryFarmAssociationsInput,
  UpdateLotteryFarmAssociationInput,
} from "./dto/lottery-farm-association.input";
import { FarmAssociationLocks } from "./farm-association-locks";
import type { LotteryFarmAssociationStatusEnum } from "./models/lottery-dealer.model";
import type {
  LotteryFarmAssociationModel,
  LotteryFarmAssociationSameNamesPayload,
  LotteryFarmAssociationsPayload,
} from "./models/lottery-farm-association.model";

type FarmAssociationRecord = Persisted<LotteryFarmAssociationDocument>;

function escapeRegex(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** 農會落庫的值。 */
interface FarmAssociationValues {
  name: string | null;
  address: string | null;
  phone: string | null;
  status: FarmAssociationStatus;
  note: string | null;
}

const TEXT_FIELDS = ["name", "address", "phone", "note"] as const;

const VALUE_FIELDS = [
  ...TEXT_FIELDS,
  "status",
] as const satisfies readonly (keyof FarmAssociationValues)[];

const BLANK: FarmAssociationValues = {
  name: null,
  address: null,
  phone: null,
  status: "active",
  note: null,
};

function valuesOf(record: FarmAssociationRecord): FarmAssociationValues {
  return {
    name: record.name,
    address: record.address,
    phone: record.phone,
    status: record.status,
    note: record.note,
  };
}

/** 缺席 = 不動、`null` = 清空;狀態是必填,`null` 視同缺席。 */
function applyInput(
  base: FarmAssociationValues,
  input: CreateLotteryFarmAssociationInput | UpdateLotteryFarmAssociationInput,
): FarmAssociationValues {
  const next = { ...base };
  for (const field of TEXT_FIELDS) {
    const value = input[field];
    if (value !== undefined) {
      next[field] = trimToNull(value);
    }
  }
  if (input.status) {
    next.status = input.status;
  }
  return next;
}

function validate(values: FarmAssociationValues): FarmAssociationValues {
  const errors = new FieldErrors();
  for (const [field, limit] of Object.entries(FARM_ASSOCIATION_TEXT_LIMITS)) {
    const value = values[field as keyof typeof FARM_ASSOCIATION_TEXT_LIMITS];
    if (value !== null && value.length > limit) {
      errors.add(field);
    }
  }
  if (values.phone !== null && !/^\d+$/.test(values.phone)) {
    errors.add("phone");
  }
  errors.throwIfAny("lottery farm association");
  return values;
}

/**
 * 農會(`dealers` → 農會分頁;客戶回饋 2026-12,正本 `docs/modules/project/dealers.md`「農會」)。藍本是批售客戶:
 *
 * - 讀取要綁 `dealers.farm-associations`(分頁的進入條件);寫入由 resolver 守 `create` / `edit`
 * - 欄位全部選填(狀態預設啟用);名稱可以重複(同名只提醒、不擋)
 * - 被任何甲類綁定的不能刪除,只能停用;刪除與綁定同時發生以版本號(`FarmAssociationLocks`)擋
 */
@Injectable()
export class FarmAssociationsService {
  constructor(
    private readonly associations: LotteryFarmAssociationsRepository,
    private readonly dealers: LotteryDealersRepository,
    private readonly orgs: OrgsRepository,
    private readonly locks: FarmAssociationLocks,
    private readonly view: DealerViewService,
    private readonly access: DealersAccess,
    private readonly audit: AuditService,
    private readonly transactions: TransactionService,
  ) {}

  async list(
    operator: OperatorContext,
    input: LotteryFarmAssociationsInput,
  ): Promise<LotteryFarmAssociationsPayload> {
    const grant = await this.access.assertReadable(
      operator,
      DEALERS_FARM_ASSOCIATIONS_KEY,
    );
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, input.pageSize ?? DEFAULT_PAGE_SIZE),
    );
    const filter: Record<string, unknown> = {};
    const keyword = input.keyword?.trim();
    if (keyword) {
      const pattern = { $regex: escapeRegex(keyword), $options: "i" };
      filter.$or = [
        { name: pattern },
        { address: pattern },
        { phone: pattern },
      ];
    }
    if (input.status) {
      filter.status = input.status;
    }
    const totalCount = await this.associations.count(operator, filter);
    const records = await this.associations.findMany(operator, filter, {
      sort: { createdAt: -1, _id: -1 },
      skip: (page - 1) * pageSize,
      limit: pageSize,
    });
    return {
      items: await this.toModels(operator, grant, records),
      totalCount,
      page,
      pageSize,
    };
  }

  async findOne(
    operator: OperatorContext,
    id: string,
  ): Promise<LotteryFarmAssociationModel> {
    const grant = await this.access.assertReadable(
      operator,
      DEALERS_FARM_ASSOCIATIONS_KEY,
    );
    return this.toModel(operator, grant, await this.mustFind(operator, id));
  }

  /**
   * 同名提醒:整個租戶(含操作者看不到的)名稱相同、還沒刪除的農會,只回名稱與電話;操作者看不到的不回電話。
   * 給新增 / 編輯頁用,要有 `create` 或 `edit`。
   */
  async sameNames(
    operator: OperatorContext,
    input: LotteryFarmAssociationSameNamesInput,
  ): Promise<LotteryFarmAssociationSameNamesPayload> {
    const grant = await this.access.assertReadable(
      operator,
      DEALERS_FARM_ASSOCIATIONS_KEY,
    );
    if (
      !grant.has(DEALERS_PERMISSIONS.farmAssociationsCreate) &&
      !grant.has(DEALERS_PERMISSIONS.farmAssociationsEdit)
    ) {
      throw authError(
        "FORBIDDEN",
        `Missing permission ${DEALERS_PERMISSIONS.farmAssociationsCreate}`,
      );
    }
    const name = trimToNull(input.name);
    if (name === null) {
      return { items: [], totalCount: 0 };
    }
    const found = await this.associations.findMany(
      await tenantBoundaryContext(this.orgs, operator, grant.tenantId),
      {
        name,
        ...(input.excludeId
          ? { _id: { $ne: toObjectId(input.excludeId, "excludeId") } }
          : {}),
      },
      { sort: { createdAt: 1, _id: 1 } },
    );
    const visibleRecords = await this.associations.findMany(
      operator,
      { _id: { $in: found.map((record) => record._id) } },
      { select: "_id" },
    );
    const visible = new Set(visibleRecords.map((record) => String(record._id)));
    const items = found.map((record) => ({
      id: String(record._id),
      name: record.name ?? name,
      phone: visible.has(String(record._id)) ? record.phone : null,
    }));
    return { items, totalCount: items.length };
  }

  async create(
    operator: OperatorContext,
    input: CreateLotteryFarmAssociationInput,
  ): Promise<LotteryFarmAssociationModel> {
    const grant = await this.access.grantOf(operator);
    const values = validate(applyInput(BLANK, input));
    const shareOrgs = input.shareOrgs ?? [];
    if (
      shareOrgs.length > 0 &&
      !grant.has(DEALERS_PERMISSIONS.farmAssociationsEdit)
    ) {
      throw authError(
        "FORBIDDEN",
        `Missing permission ${DEALERS_PERMISSIONS.farmAssociationsEdit}`,
      );
    }
    const created = await this.transactions.withTransaction(async () => {
      const record = await this.associations.create(operator, {
        ...values,
        shareOrgs: normalizeShareOrgs(shareOrgs),
      });
      await this.locks.create(operator, record);
      await this.audit.record(operator, {
        action: AUDIT_ACTIONS.farmAssociationCreate,
        targetType: AUDIT_TARGETS.farmAssociation,
        targetId: record._id,
        after: {
          ...Object.fromEntries(
            VALUE_FIELDS.filter((field) => values[field] !== null).map(
              (field) => [field, values[field]],
            ),
          ),
          ...(shareOrgs.length > 0
            ? { shareOrgs: toShareOrgModels(record.shareOrgs) }
            : {}),
        },
      });
      return record;
    });
    return this.toModel(operator, grant, created);
  }

  async update(
    operator: OperatorContext,
    input: UpdateLotteryFarmAssociationInput,
  ): Promise<LotteryFarmAssociationModel> {
    const grant = await this.access.grantOf(operator);
    const current = await this.mustFindOwn(operator, input.id);
    if (input.shareOrgs === null) {
      throw validationError("shareOrgs cannot be null", ["shareOrgs"]);
    }
    const before = valuesOf(current);
    const values = validate(applyInput(before, input));
    const changed = VALUE_FIELDS.filter(
      (field) => before[field] !== values[field],
    );
    const pick = (source: FarmAssociationValues) =>
      Object.fromEntries(changed.map((field) => [field, source[field]]));
    const set: Record<string, unknown> = {
      ...pick(values),
      ...(input.shareOrgs === undefined ? {} : { shareOrgs: input.shareOrgs }),
    };
    if (Object.keys(set).length > 0) {
      await this.transactions.withTransaction(async () => {
        const updated = await this.associations.updateById(
          operator,
          current._id,
          { $set: set },
        );
        if (updated === null) {
          throw notFoundError(`farm association not found: ${input.id}`);
        }
        const isShareGiven = input.shareOrgs !== undefined;
        await this.audit.record(operator, {
          action: AUDIT_ACTIONS.farmAssociationEdit,
          targetType: AUDIT_TARGETS.farmAssociation,
          targetId: current._id,
          before: {
            ...pick(before),
            ...(isShareGiven
              ? { shareOrgs: toShareOrgModels(current.shareOrgs) }
              : {}),
          },
          after: {
            ...pick(values),
            ...(isShareGiven
              ? { shareOrgs: toShareOrgModels(updated.shareOrgs) }
              : {}),
          },
        });
      });
    }
    return this.toModel(
      operator,
      grant,
      await this.mustFind(operator, input.id),
    );
  }

  async delete(operator: OperatorContext, id: string): Promise<string> {
    const current = await this.mustFindOwn(operator, id);
    await this.transactions.withTransaction(async () => {
      // 先碰版本號:同時有人把甲類綁到這個農會時,兩個交易在這裡衝突、重跑後看得到對方
      await this.locks.bump(operator, current);
      if (await this.isBound(operator, current.tenantId, current._id)) {
        throw validationError(
          "farm association is bound by class A dealers: deactivate it instead",
          ["id"],
          DEALER_REASONS.farmAssociationInUse,
        );
      }
      const deleted = await this.associations.softDeleteById(
        operator,
        current._id,
      );
      if (!deleted) {
        throw notFoundError(`farm association not found: ${id}`);
      }
      await this.audit.record(operator, {
        action: AUDIT_ACTIONS.farmAssociationDelete,
        targetType: AUDIT_TARGETS.farmAssociation,
        targetId: current._id,
        before: { ...valuesOf(current) },
      });
    });
    return String(current._id);
  }

  // ---- 內部 ----

  /** 整個租戶有沒有甲類綁著這個農會(含操作者看不到的;租戶邊界出口只回有無)。 */
  private async isBound(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    associationId: Types.ObjectId,
  ): Promise<boolean> {
    if (tenantId === null) {
      return (
        (await this.dealers.count(operator, {
          farmAssociationId: associationId,
        })) > 0
      );
    }
    return this.dealers.existsInTenant(operator, tenantId, {
      farmAssociationId: associationId,
    });
  }

  private async mustFind(
    operator: OperatorContext,
    id: string,
  ): Promise<FarmAssociationRecord> {
    const record = await this.associations.findById(
      operator,
      toObjectId(id, "id"),
    );
    if (record === null) {
      throw notFoundError(`farm association not found: ${id}`);
    }
    return record;
  }

  /** 要改的農會:看得到,且歸屬組織在可見範圍內(共用進來的只能看 → `NOT_FOUND`,ADR-0014)。 */
  private async mustFindOwn(
    operator: OperatorContext,
    id: string,
  ): Promise<FarmAssociationRecord> {
    const record = await this.mustFind(operator, id);
    if (!isOrgVisible(operator, record.orgId)) {
      throw notFoundError(`farm association not found: ${id}`);
    }
    return record;
  }

  private async toModel(
    operator: OperatorContext,
    grant: DealersGrant,
    record: FarmAssociationRecord,
  ): Promise<LotteryFarmAssociationModel> {
    const [model] = await this.toModels(operator, grant, [record]);
    if (model === undefined) {
      throw notFoundError(`farm association not found: ${String(record._id)}`);
    }
    return model;
  }

  /** 綁定的甲類筆數:讀者看得到的甲類(與「綁定的甲類」分頁同一批)。 */
  private async boundCounts(
    operator: OperatorContext,
    ids: readonly Types.ObjectId[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (ids.length === 0) {
      return counts;
    }
    const bound = await this.dealers.findMany(
      operator,
      { type: "a", farmAssociationId: { $in: [...ids] } },
      { select: "farmAssociationId" },
    );
    for (const dealer of bound) {
      const key = String(dealer.farmAssociationId);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }

  private async toModels(
    operator: OperatorContext,
    grant: DealersGrant,
    records: readonly FarmAssociationRecord[],
  ): Promise<LotteryFarmAssociationModel[]> {
    const users = await this.view.userNames(
      operator,
      records.flatMap((record) => [record.createdBy, record.updatedBy]),
    );
    const orgNames = await this.view.orgNames(
      operator,
      grant.tenantId,
      records.map((record) => record.orgId),
    );
    const counts = await this.boundCounts(
      operator,
      records.map((record) => record._id),
    );
    const mayEdit = grant.has(DEALERS_PERMISSIONS.farmAssociationsEdit);
    return records.map((record) => {
      const isOwned = isOrgVisible(operator, record.orgId);
      return {
        id: String(record._id),
        name: record.name,
        address: record.address,
        phone: record.phone,
        status: record.status as LotteryFarmAssociationStatusEnum,
        note: record.note,
        boundDealerCount: counts.get(String(record._id)) ?? 0,
        createdBy: userRefOf(record.createdBy, users),
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        updatedBy: userRefOf(record.updatedBy, users),
        ownerOrgName: orgNames.get(String(record.orgId)) ?? null,
        shareOrgs: toShareOrgModels(record.shareOrgs),
        isShared: !isOwned,
        abilities: { canEdit: isOwned && mayEdit },
      };
    });
  }
}
