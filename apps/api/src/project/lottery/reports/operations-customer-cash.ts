import { Injectable } from "@nestjs/common";

import {
  CUSTOMER_ADVANCE_TYPES,
  customerAdvanceEffectOf,
} from "@repo/domain/project/lottery-accounts";

import type { OperatorContext } from "../../../database/operator-context";
import { LotteryCustomerAdvanceTransactionsRepository } from "../../database/lottery-accounts/lottery-accounts.repositories";
import type { LotteryOperationsCustomerAdvancesModel } from "./models/operations-customer-cash.model";
import type { StorePeriod } from "./report-periods";

/**
 * 營運報表「客戶代墊款」區塊(專案規格 11.2、10.5;客戶回饋 2026-12):這家店的客戶代墊款帳戶在期間內
 * 依類型的交易(沖正抵掉原交易)與期末餘額(客戶欠店 / 店欠客戶分開加總)。
 *
 * 口徑(L-2):代墊、應付客戶從交班結帳記(核准時、時間 = 送出交班),和「交班申報」區塊同一筆錢;
 * 收回、支付客戶從看板記,同一筆錢也在「現金移動」區塊的兩列。這裡是帳戶的角度,不和那兩個區塊相加。
 */
@Injectable()
export class OperationsCustomerCash {
  constructor(
    private readonly transactions: LotteryCustomerAdvanceTransactionsRepository,
  ) {}

  async customerAdvancesOf(
    reader: OperatorContext,
    period: StorePeriod,
  ): Promise<LotteryOperationsCustomerAdvancesModel> {
    // 交易帶帳戶的分店(帳戶建立後不能改分店,C1):一次查完,不先查帳戶
    const rows = await this.transactions.findMany(
      reader,
      { orgId: period.orgId, occurredAt: { $lt: period.to } },
      { select: "accountId type amount reversalOf occurredAt" },
    );
    const types = CUSTOMER_ADVANCE_TYPES.map((type) => {
      const result = { type, count: 0, amount: 0, reversalCount: 0 };
      for (const row of rows) {
        if (row.type !== type || row.occurredAt < period.from) {
          continue;
        }
        if (row.reversalOf === null) {
          result.count += 1;
          result.amount += row.amount;
        } else {
          result.reversalCount += 1;
          result.amount -= row.amount;
        }
      }
      return result;
    });
    const balances = new Map<string, number>();
    for (const row of rows) {
      const key = String(row.accountId);
      balances.set(
        key,
        (balances.get(key) ?? 0) + customerAdvanceEffectOf(row),
      );
    }
    let customerOwes = 0;
    let storeOwes = 0;
    for (const balance of balances.values()) {
      if (balance > 0) {
        customerOwes += balance;
      } else {
        storeOwes -= balance;
      }
    }
    return { types, customerOwes, storeOwes };
  }
}
