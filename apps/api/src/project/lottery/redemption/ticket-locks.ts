import { Injectable } from "@nestjs/common";
import type { Types } from "mongoose";

import { OrgsRepository } from "../../../database/database.module";
import type { OperatorContext } from "../../../database/operator-context";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { LotteryTicketLocksRepository } from "../../database/lottery-redemptions/lottery-redemptions.repository";
import type { TicketLockSource } from "../../database/lottery-redemptions/lottery-ticket-lock.schema";
import { isDuplicateKeyError } from "../accounts/accounts-error";

/** 一張刮刮樂(租戶內以遊戲代號 + 本號 + 張號認)。 */
export interface LockedTicket {
  tenantId: Types.ObjectId | null;
  gameCode: string;
  bookNo: string;
  ticketNo: string;
}

/** 這張被誰鎖住:來源與紀錄、上鎖的分店。 */
export interface TicketLockHolder {
  source: TicketLockSource;
  sourceId: Types.ObjectId;
  orgId: Types.ObjectId;
}

/** 這張已被兌過(店面兌獎或銀未兌)。`holder` = 交易回復後查到的那一筆;剛好被釋放 = null。 */
export class TicketLockedError extends Error {
  constructor(readonly holder: TicketLockHolder | null) {
    super("ticket already locked");
    this.name = "TicketLockedError";
  }
}

/**
 * 票號鎖的唯一讀寫入口(客戶回饋 2026-12 B7 / M-3;正本 `docs/modules/project/accounts.md`「銀未兌」):
 * **同一張刮刮樂在整個租戶只能被兌一次**(店面兌獎與銀未兌共用)。
 *
 * - `lock`:**在呼叫端的交易內**寫一筆鎖(沿用進行中的交易);撞到部分唯一索引 → `TicketLockedError`
 *   (交易會被回復;呼叫端在交易外以 `holderOf` 查是誰鎖住的,回自己的錯誤)
 * - `release`:撤銷兌獎、沖正銀未兌時在同一個交易把那筆來源的鎖寫上 `releasedAt`
 * - 讀寫一律以租戶邊界(另一家店的紀錄不在操作者的可見範圍,也要擋下 / 釋放)
 */
@Injectable()
export class TicketLocks {
  constructor(
    private readonly locks: LotteryTicketLocksRepository,
    private readonly orgs: OrgsRepository,
  ) {}

  /** 還鎖著這張的那一筆;沒有 = null。 */
  async holderOf(
    operator: OperatorContext,
    ticket: LockedTicket,
  ): Promise<TicketLockHolder | null> {
    const reader = await tenantBoundaryContext(
      this.orgs,
      operator,
      ticket.tenantId,
    );
    const found = await this.locks.findOne(reader, {
      gameCode: ticket.gameCode,
      bookNo: ticket.bookNo,
      ticketNo: ticket.ticketNo,
      releasedAt: null,
    });
    return found === null
      ? null
      : {
          source: found.source,
          sourceId: found.sourceId,
          orgId: found.orgId,
        };
  }

  /** 交易內上鎖;這張已鎖住 → `TicketLockedError`(holder 為 null,呼叫端在交易外再查)。 */
  async lock(
    operator: OperatorContext,
    ticket: LockedTicket,
    owner: {
      orgId: Types.ObjectId;
      source: TicketLockSource;
      sourceId: Types.ObjectId;
    },
  ): Promise<void> {
    const writer = await tenantBoundaryContext(
      this.orgs,
      operator,
      ticket.tenantId,
    );
    try {
      await this.locks.create(writer, {
        orgId: owner.orgId,
        gameCode: ticket.gameCode,
        bookNo: ticket.bookNo,
        ticketNo: ticket.ticketNo,
        source: owner.source,
        sourceId: owner.sourceId,
        releasedAt: null,
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new TicketLockedError(null);
      }
      throw error;
    }
  }

  /** 交易內釋放這筆來源的鎖(沒有 = 不做事:上鎖之前的舊兌獎紀錄由 migration 補鎖,補之前撤銷的沒有鎖)。 */
  async release(
    operator: OperatorContext,
    tenantId: Types.ObjectId | null,
    sourceId: Types.ObjectId,
  ): Promise<void> {
    const writer = await tenantBoundaryContext(this.orgs, operator, tenantId);
    await this.locks.updateMany(
      writer,
      { sourceId, releasedAt: null },
      { $set: { releasedAt: new Date() } },
    );
  }
}
