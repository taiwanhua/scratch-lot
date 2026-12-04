import { Injectable } from "@nestjs/common";
import { Types } from "mongoose";

import { type LocalDate, localDateOf } from "@repo/domain/form";
import {
  discontinuedFilterOf,
  discontinuedStateOf,
  isExpiryFilterState,
} from "@repo/domain/project/lottery";
import {
  GAME_STATUS,
  MASTER_DATA_MODULE_KEYS,
  MASTER_DATA_PERMISSIONS,
  bookPriceOf,
  isGameStatus,
} from "@repo/domain/project/lottery-master-data";

import { AuditService } from "../../../audit/audit.service";
import type { Persisted } from "../../../database/base.repository";
import { OrgsRepository } from "../../../database/database.module";
import {
  type OperatorContext,
  isOrgVisible,
} from "../../../database/operator-context";
import { tenantTimezoneOf } from "../../../database/tenant-timezone";
import {
  type LotteryGameDocument,
  LotteryGamesRepository,
} from "../../database/lottery-games/lottery-games.repository";
import { rootOrgError } from "../../tenant-scope/root-org";
import { MasterDataAccess, type MasterDataGrant } from "../master-data-access";
import {
  MASTER_DATA_REASONS,
  notFoundError,
  validationError,
} from "../master-data-error";
import { type OperatorTenant, tenantOfOperator } from "../master-data-tenant";
import type {
  CreateLotteryGameInput,
  DeleteLotteryGameInput,
  LotteryGamesInput,
  UpdateLotteryGameInput,
} from "./dto/lottery-game.input";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "./dto/lottery-game.input";
import { isSameValue, requestedGameValues, snapshotOf } from "./game-changes";
import { type GameDateValues, gameDateValuesOf } from "./game-dates";
import { isGameInUse } from "./game-usage";
import {
  GameFieldErrors,
  checkColor,
  checkDefaultRate,
  checkGameCode,
  checkName,
  checkNote,
  checkStatus,
  checkTicketsPerBook,
  checkUnitPrice,
} from "./game-validation";
import type {
  DeleteLotteryGamePayload,
  LotteryGameModel,
  LotteryGamesPayload,
} from "./models/lottery-game.model";

type GameRecord = Persisted<LotteryGameDocument>;

/** 租戶時區與今天(停售日的標示與篩選)。 */
interface GameClock {
  timezone: string;
  today: LocalDate;
}

const AUDIT_TARGET_TYPE = "lottery_game";
const AUDIT = {
  create: "lottery-game.create",
  edit: "lottery-game.edit",
  delete: "lottery-game.delete",
} as const;

/** 有庫存後鎖定的三個欄位。 */
const LOCKED_FIELDS = ["gameCode", "unitPrice", "ticketsPerBook"] as const;

/** MongoDB 唯一索引衝突。 */
const DUPLICATE_KEY_ERROR = 11_000;

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR
  );
}

function escapeRegex(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * 遊戲(`master-data` → 遊戲分頁;專案規格 5.1,正本 `docs/modules/project/master-data.md`)。
 *
 * - **範圍**:遊戲宣告「可共用、預設全部分店、清單固定」(ADR-0014):建立歸當前組織,
 *   整個租戶的分店都看得到;只有歸屬組織在自己可見範圍內的才改得到 / 刪得到(共用進來的只能看)。
 *   查詢另釘在當前組織的租戶;別租戶的遊戲回 `NOT_FOUND`
 * - **讀取**:要綁 `master-data.games`(遊戲分頁);寫入另由 resolver 守 create / edit / delete
 * - **有庫存**(`isGameInUse`,P15 / P17 / P18 登記)後:代號、面額、張數不能改,不能刪除
 * - **日期**:兌獎截止日必填;上市日、停售日不收,存檔時由兌獎截止日推算並存(`gameDateValuesOf`,租戶時區)
 */
@Injectable()
export class LotteryGamesService {
  constructor(
    private readonly games: LotteryGamesRepository,
    private readonly access: MasterDataAccess,
    private readonly audit: AuditService,
    private readonly orgs: OrgsRepository,
  ) {}

  // ---- 讀 ----

  async list(
    operator: OperatorContext,
    input: LotteryGamesInput,
  ): Promise<LotteryGamesPayload> {
    const grant = await this.access.assertModule(
      operator,
      MASTER_DATA_MODULE_KEYS.games,
    );
    const page = Math.max(1, input.page ?? 1);
    const pageSize = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, input.pageSize ?? DEFAULT_PAGE_SIZE),
    );
    const tenant = tenantOfOperator(operator);
    if (tenant === null) {
      return { items: [], totalCount: 0, page, pageSize };
    }
    const keyword = input.keyword?.trim();
    const clock = await this.todayOf(operator, tenant);
    const discontinued = isExpiryFilterState(input.discontinued)
      ? discontinuedFilterOf(
          input.discontinued,
          clock.today,
          clock.timezone,
          GAME_STATUS.onSale,
        )
      : {};
    // 狀態與停售日篩選都給時取交集:停售日篩選限販售中,狀態選停售 → 沒有結果
    const statusFilter =
      isGameStatus(input.status) &&
      "status" in discontinued &&
      input.status !== discontinued.status
        ? { _id: { $in: [] } }
        : {};
    const filter = {
      tenantId: tenant.tenantId,
      ...(isGameStatus(input.status) ? { status: input.status } : {}),
      ...discontinued,
      ...statusFilter,
      ...(input.unitPrice === undefined || input.unitPrice === null
        ? {}
        : { unitPrice: input.unitPrice }),
      ...(keyword
        ? {
            $or: [
              { gameCode: { $regex: escapeRegex(keyword), $options: "i" } },
              { name: { $regex: escapeRegex(keyword), $options: "i" } },
            ],
          }
        : {}),
    };
    const totalCount = await this.games.count(operator, filter);
    const documents = await this.games.findMany(operator, filter, {
      sort: { gameCode: -1, _id: -1 },
      skip: (page - 1) * pageSize,
      limit: pageSize,
    });
    const items = await Promise.all(
      documents.map((document) =>
        this.toModel(operator, document, grant, clock),
      ),
    );
    return { items, totalCount, page, pageSize };
  }

  async findOne(
    operator: OperatorContext,
    id: string,
  ): Promise<LotteryGameModel> {
    const grant = await this.access.assertModule(
      operator,
      MASTER_DATA_MODULE_KEYS.games,
    );
    const { game } = await this.mustFind(operator, id);
    return this.toModel(operator, game, grant);
  }

  // ---- 寫 ----

  async create(
    operator: OperatorContext,
    input: CreateLotteryGameInput,
  ): Promise<LotteryGameModel> {
    const tenant = this.mustTenant(operator);
    const errors = new GameFieldErrors();
    const gameCode = checkGameCode(input.gameCode, errors);
    const name = checkName(input.name, errors);
    const unitPrice = checkUnitPrice(input.unitPrice, errors);
    const ticketsPerBook = checkTicketsPerBook(input.ticketsPerBook, errors);
    const defaultRate = checkDefaultRate(input.defaultRate, errors);
    const color = checkColor(input.color ?? null, errors);
    const status = checkStatus(input.status ?? GAME_STATUS.onSale, errors);
    const note = checkNote(input.note ?? null, errors);
    const claimDeadline = input.claimDeadline ?? errors.add("claimDeadline");
    if (
      errors.fields.length > 0 ||
      claimDeadline === null ||
      gameCode === null ||
      name === null ||
      unitPrice === null ||
      ticketsPerBook === null ||
      defaultRate === null
    ) {
      throw validationError("lottery game input is invalid", errors.fields);
    }
    await this.assertCodeAvailable(operator, tenant, gameCode);
    const data = {
      gameCode,
      name,
      unitPrice,
      ticketsPerBook,
      bookPrice: bookPriceOf(unitPrice, ticketsPerBook),
      defaultRate,
      color,
      status,
      ...(await this.dateValuesOf(operator, tenant, claimDeadline)),
      note,
    };
    // 歸當前組織(BaseRepository 寫入);共用清單固定為全部分店(schema 宣告)
    const created = await this.saving(gameCode, () =>
      this.games.create(operator, data),
    );
    await this.audit.record(operator, {
      action: AUDIT.create,
      targetType: AUDIT_TARGET_TYPE,
      targetId: created._id,
      after: data,
    });
    return this.toModel(operator, created, await this.access.grantOf(operator));
  }

  async update(
    operator: OperatorContext,
    input: UpdateLotteryGameInput,
  ): Promise<LotteryGameModel> {
    const { game, tenant } = await this.mustFind(operator, input.id);
    const errors = new GameFieldErrors();
    const next = requestedGameValues(input, errors);
    // 兌獎截止日必填:還沒有值(舊資料)又沒送 → 擋下;送了就重算上市日 / 停售日
    if (next.claimDeadline === undefined && !game.claimDeadline) {
      errors.add("claimDeadline");
    }
    if (errors.fields.length > 0) {
      throw validationError("lottery game input is invalid", errors.fields);
    }
    if (next.claimDeadline instanceof Date) {
      Object.assign(
        next,
        await this.dateValuesOf(operator, tenant, next.claimDeadline),
      );
    }
    const current = snapshotOf(game);
    const changed = Object.keys(next).filter(
      (key) => !isSameValue(next[key], current[key]),
    );
    const lockedChanges = LOCKED_FIELDS.filter((key) => changed.includes(key));
    if (
      lockedChanges.length > 0 &&
      (await isGameInUse(tenant.tenantId, game._id))
    ) {
      throw validationError(
        `lottery game is in use: ${lockedChanges.join(", ")} are locked`,
        [...lockedChanges],
        MASTER_DATA_REASONS.gameInUse,
      );
    }
    if (changed.includes("gameCode")) {
      await this.assertCodeAvailable(operator, tenant, next.gameCode as string);
    }
    if (changed.length === 0) {
      return this.toModel(operator, game, await this.access.grantOf(operator));
    }

    const set: Record<string, unknown> = {};
    const before: Record<string, unknown> = {};
    for (const key of changed) {
      set[key] = next[key];
      before[key] = current[key] ?? null;
    }
    if (changed.includes("unitPrice") || changed.includes("ticketsPerBook")) {
      set.bookPrice = bookPriceOf(
        (set.unitPrice as number | undefined) ?? game.unitPrice,
        (set.ticketsPerBook as number | undefined) ?? game.ticketsPerBook,
      );
      before.bookPrice = game.bookPrice;
    }
    const updated = await this.saving(
      (set.gameCode as string | undefined) ?? game.gameCode,
      () =>
        this.games.updateById(operator, game._id, {
          $set: set,
        }),
    );
    if (!updated) {
      throw notFoundError(`lottery game not found: ${input.id}`);
    }
    await this.audit.record(operator, {
      action: AUDIT.edit,
      targetType: AUDIT_TARGET_TYPE,
      targetId: updated._id,
      before,
      after: set,
    });
    return this.toModel(operator, updated, await this.access.grantOf(operator));
  }

  /** 刪除:軟刪除;只有從未被本、叫貨單、進貨單引用的遊戲可以刪(否則只能停售)。 */
  async remove(
    operator: OperatorContext,
    input: DeleteLotteryGameInput,
  ): Promise<DeleteLotteryGamePayload> {
    const { game, tenant } = await this.mustFind(operator, input.id);
    if (await isGameInUse(tenant.tenantId, game._id)) {
      throw validationError(
        "lottery game is in use and cannot be deleted",
        ["id"],
        MASTER_DATA_REASONS.gameInUse,
      );
    }
    const deleted = await this.games.softDeleteById(operator, game._id);
    if (!deleted) {
      throw notFoundError(`lottery game not found: ${input.id}`);
    }
    await this.audit.record(operator, {
      action: AUDIT.delete,
      targetType: AUDIT_TARGET_TYPE,
      targetId: deleted._id,
      before: { gameCode: game.gameCode, name: game.name },
    });
    return { success: true, deletedId: String(deleted._id) };
  }

  // ---- 內部 ----

  /** 寫入撞到代號唯一索引(兩個請求同時送出同一個代號)時,與事前檢查回同一個錯誤。 */
  private async saving<T>(
    gameCode: string,
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }
      throw validationError(
        `game code already exists: ${gameCode}`,
        ["gameCode"],
        MASTER_DATA_REASONS.gameCodeDuplicate,
      );
    }
  }

  /** 兌獎截止日 → 要存的三個日期(租戶時區的日曆日)。 */
  private async dateValuesOf(
    operator: OperatorContext,
    tenant: OperatorTenant,
    claimDeadline: Date,
  ): Promise<GameDateValues> {
    const timezone = await tenantTimezoneOf(
      this.orgs,
      operator,
      tenant.tenantId,
    );
    return gameDateValuesOf(claimDeadline, timezone);
  }

  /** 租戶時區的今天(停售日的標示與篩選)。 */
  private async todayOf(
    operator: OperatorContext,
    tenant: OperatorTenant,
  ): Promise<GameClock> {
    const timezone = await tenantTimezoneOf(
      this.orgs,
      operator,
      tenant.tenantId,
    );
    return { timezone, today: localDateOf(Date.now(), timezone) };
  }

  /** 操作者所在的租戶:沒有當前組織 → `NOT_FOUND`;站在根組織 → `FORBIDDEN` + `TENANT_ONLY`(根組織沒有遊戲)。 */
  private mustTenant(operator: OperatorContext): OperatorTenant {
    const tenant = tenantOfOperator(operator);
    if (tenant === null) {
      throw notFoundError("operator has no current org");
    }
    if (tenant.tenantId === null) {
      throw rootOrgError();
    }
    return tenant;
  }

  /** 操作者看得到(含共用進來)、且在當前租戶的那一筆;別租戶、已刪除、id 不合法一律 `NOT_FOUND`。 */
  private async mustFind(
    operator: OperatorContext,
    id: string,
  ): Promise<{ game: GameRecord; tenant: OperatorTenant }> {
    const tenant = this.mustTenant(operator);
    const game = Types.ObjectId.isValid(id)
      ? await this.games.findOne(operator, {
          _id: new Types.ObjectId(id),
          tenantId: tenant.tenantId,
        })
      : null;
    if (!game) {
      throw notFoundError(`lottery game not found: ${id}`);
    }
    return { game, tenant };
  }

  private async assertCodeAvailable(
    operator: OperatorContext,
    tenant: OperatorTenant,
    gameCode: string,
  ): Promise<void> {
    // 代號是整個租戶唯一(含操作者看不到的分店建的):租戶邊界出口只回有無。
    // 只在代號變了才查,所以命中的一定是別筆;根組織進不來(`mustTenant` → TENANT_ONLY),tenantId 一定有值
    const duplicate =
      tenant.tenantId !== null &&
      (await this.games.existsInTenant(operator, tenant.tenantId, {
        gameCode,
      }));
    if (duplicate) {
      throw validationError(
        `game code already exists: ${gameCode}`,
        ["gameCode"],
        MASTER_DATA_REASONS.gameCodeDuplicate,
      );
    }
  }

  private async toModel(
    operator: OperatorContext,
    game: GameRecord,
    grant: MasterDataGrant,
    known?: GameClock,
  ): Promise<LotteryGameModel> {
    const inUse = await isGameInUse(game.tenantId, game._id);
    const clock =
      known ??
      (await this.todayOf(operator, { tenantId: game.tenantId ?? null }));
    const discontinued = discontinuedStateOf(
      {
        onSale: game.status === GAME_STATUS.onSale,
        discontinuedAt: game.discontinuedAt,
      },
      clock.today,
      clock.timezone,
    );
    // 共用進來的(別的組織建的)只能看:修改 / 刪除照可見範圍(ADR-0014)
    const owned = isOrgVisible(operator, game.orgId);
    return {
      id: String(game._id),
      gameCode: game.gameCode,
      name: game.name,
      unitPrice: game.unitPrice,
      ticketsPerBook: game.ticketsPerBook,
      bookPrice: game.bookPrice,
      defaultRate: game.defaultRate,
      color: game.color ?? null,
      status: game.status,
      launchedAt: game.launchedAt ?? null,
      discontinuedAt: game.discontinuedAt ?? null,
      discontinuedState: discontinued.state,
      daysToDiscontinued: discontinued.days,
      claimDeadline: game.claimDeadline ?? null,
      note: game.note ?? null,
      inUse,
      createdAt: game.createdAt,
      updatedAt: game.updatedAt,
      abilities: {
        canEdit: owned && grant.has(MASTER_DATA_PERMISSIONS.gamesEdit),
        canDelete:
          owned && grant.has(MASTER_DATA_PERMISSIONS.gamesDelete) && !inUse,
      },
    };
  }
}
