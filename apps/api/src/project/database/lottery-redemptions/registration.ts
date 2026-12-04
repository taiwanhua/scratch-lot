import type { DatabaseRegistration } from "../../../database/registration";
import {
  LOTTERY_REDEMPTIONS_COLLECTION,
  LotteryRedemption,
  LotteryRedemptionSchema,
} from "./lottery-redemption.schema";
import {
  LotteryRedemptionsRepository,
  LotteryTicketLocksRepository,
} from "./lottery-redemptions.repository";
import {
  LOTTERY_TICKET_LOCKS_COLLECTION,
  LotteryTicketLock,
  LotteryTicketLockSchema,
} from "./lottery-ticket-lock.schema";

/**
 * 兌獎紀錄的資料登記:兌獎紀錄與票號鎖(兌獎與銀未兌共用,B7)兩張模組資料表、各一個 BaseRepository;
 * 組織歸屬檢查只看兌獎紀錄(鎖跟著紀錄,不另算組織有沒有資料)。
 */
export const LOTTERY_REDEMPTIONS_REGISTRATION: DatabaseRegistration = {
  key: "lottery-redemptions",
  models: [
    {
      name: LotteryRedemption.name,
      collection: LOTTERY_REDEMPTIONS_COLLECTION,
      schema: LotteryRedemptionSchema,
    },
    {
      name: LotteryTicketLock.name,
      collection: LOTTERY_TICKET_LOCKS_COLLECTION,
      schema: LotteryTicketLockSchema,
    },
  ],
  repositories: [
    {
      modelName: LotteryRedemption.name,
      provider: LotteryRedemptionsRepository,
    },
    {
      modelName: LotteryTicketLock.name,
      provider: LotteryTicketLocksRepository,
    },
  ],
  orgDataChecks: [
    {
      key: "lottery-redemptions",
      modelName: LotteryRedemption.name,
      repository: LotteryRedemptionsRepository,
      ownerField: "orgId",
    },
  ],
};
