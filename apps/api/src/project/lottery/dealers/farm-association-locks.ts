import { Injectable } from "@nestjs/common";
import type { Types } from "mongoose";

import { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import {
  LotteryFarmAssociationLocksRepository,
  LotteryFarmAssociationsRepository,
} from "../../database/lottery-dealers/lottery-dealers.repository";
import { DEALER_REASONS, validationError } from "./dealers-error";

/** 守門文件要知道的農會欄位。 */
interface LockTarget {
  _id: Types.ObjectId;
  orgId: Types.ObjectId;
  tenantId: Types.ObjectId | null;
}

/**
 * 農會的版本號(守門文件 `lottery_farm_association_locks`;做法同 `WholesaleCustomerDocuments.serialize`):
 * 「甲類綁定農會」與「刪除農會」在各自的交易裡都呼叫 `bump`,兩個交易在同一筆上寫入衝突、由 `TransactionService`
 * 重跑,重跑的一方看得到對方 —— 不會留下綁在已刪除農會上的甲類,也不會刪掉剛被綁定的農會。
 *
 * 守門文件歸屬組織同農會;綁定的人可能是共用進來的(看不到守門文件),所以以農會的租戶邊界讀寫(例外寫入)。
 */
@Injectable()
export class FarmAssociationLocks {
  constructor(
    private readonly locks: LotteryFarmAssociationLocksRepository,
    private readonly associations: LotteryFarmAssociationsRepository,
    private readonly orgs: OrgsRepository,
  ) {}

  /**
   * 甲類要綁這個農會(新增,或換成另一個農會;在經銷商的交易裡呼叫):要看得到(自己的或共用進來的)、還沒刪除、
   * 啟用中,再把版本號加 1 —— 與同時進行的刪除互相衝突。保留原本綁的(沒換)不呼叫,所以停用後已綁的照常。
   */
  async bind(
    operator: OperatorContext,
    associationId: Types.ObjectId,
  ): Promise<void> {
    const association = await this.associations.findById(
      operator,
      associationId,
    );
    if (association === null) {
      throw validationError(
        "farm association not found",
        ["farmAssociationId"],
        DEALER_REASONS.referenceNotFound,
      );
    }
    if (association.status !== "active") {
      throw validationError(
        "farm association is inactive",
        ["farmAssociationId"],
        DEALER_REASONS.farmAssociationInactive,
      );
    }
    await this.bump(operator, association);
  }

  /**
   * 交易內把這個農會的版本號加 1(必須在 `withTransaction` 裡呼叫;session 由交易自動帶)。
   * 守門文件在新增農會時建(`create`),沒有的(例:直接寫進資料庫的)在同一個交易裡先建。
   */
  async bump(
    operator: OperatorContext,
    association: LockTarget,
  ): Promise<void> {
    const context = await tenantBoundaryContext(
      this.orgs,
      operator,
      association.tenantId,
    );
    const touched = await this.locks.findOneAndUpdate(
      context,
      { farmAssociationId: association._id },
      { $inc: { version: 1 } },
    );
    if (touched === null) {
      await this.insert(context, association);
    }
  }

  /** 新增農會時(同一個交易)建守門文件。 */
  async create(
    operator: OperatorContext,
    association: LockTarget,
  ): Promise<void> {
    await this.insert(
      await tenantBoundaryContext(this.orgs, operator, association.tenantId),
      association,
    );
  }

  private async insert(
    context: OperatorContext,
    association: LockTarget,
  ): Promise<void> {
    await this.locks.create(context, {
      orgId: association.orgId,
      farmAssociationId: association._id,
      version: 0,
    });
  }
}
