import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { HydratedDocument } from "mongoose";

import {
  BaseRepository,
  type RepositoryModel,
} from "../../../database/base.repository";
import { LotteryRedemption } from "./lottery-redemption.schema";
import { LotteryTicketLock } from "./lottery-ticket-lock.schema";

export type LotteryRedemptionDocument = HydratedDocument<LotteryRedemption>;
export type LotteryTicketLockDocument = HydratedDocument<LotteryTicketLock>;

/** lottery_redemptions(兌獎紀錄,專案規格 6.5)。 */
@Injectable()
export class LotteryRedemptionsRepository extends BaseRepository<
  LotteryRedemption,
  LotteryRedemptionDocument
> {
  constructor(
    @InjectModel(LotteryRedemption.name)
    model: RepositoryModel<LotteryRedemption, LotteryRedemptionDocument>,
  ) {
    super(model);
  }
}

/** lottery_ticket_locks(票號鎖:兌獎與銀未兌共用;寫入只經 `TicketLocks`)。 */
@Injectable()
export class LotteryTicketLocksRepository extends BaseRepository<
  LotteryTicketLock,
  LotteryTicketLockDocument
> {
  constructor(
    @InjectModel(LotteryTicketLock.name)
    model: RepositoryModel<LotteryTicketLock, LotteryTicketLockDocument>,
  ) {
    super(model);
  }
}
