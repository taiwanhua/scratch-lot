import {
  Field,
  Float,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import {
  LotteryOperationsCustomerAdvancesModel,
  LotteryOperationsShiftDeclaredModel,
} from "./operations-customer-cash.model";
import { LotteryOperationsUnredeemedPrizesModel } from "./operations-unredeemed-prizes.model";
import { LotteryOperationsWholesaleModel } from "./operations-wholesale.model";

/** 張數 + 金額。 */
@ObjectType("LotteryReportQty")
export class LotteryReportQtyModel {
  @Field(() => Int)
  count!: number;

  @Field(() => Float)
  amount!: number;
}

/** 手動標記售出:一種原因一列(欄位管理「手動標記原因」;名稱照目前的選項,停用的顯示代碼)。 */
@ObjectType("LotteryReportReasonQty")
export class LotteryReportReasonQtyModel {
  @Field(() => String)
  reasonKey!: string;

  @Field(() => String)
  reason!: string;

  @Field(() => Int)
  count!: number;

  @Field(() => Float)
  amount!: number;
}

/** 銷售依遊戲展開的一列。 */
@ObjectType("LotteryOperationsGameSales")
export class LotteryOperationsGameSalesModel {
  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  @Field(() => Int)
  unitPrice!: number;

  /** 售出(刷條碼 + 手動 + 盤點補登)張數 */
  @Field(() => Int)
  sold!: number;

  /** 撤銷張數 */
  @Field(() => Int)
  undone!: number;

  /** 淨銷售金額 */
  @Field(() => Float)
  netAmount!: number;

  /** 已售張數的單張成本合計(沒有 `reports.show-cost` = null) */
  @Field(() => Float, { nullable: true })
  cost!: number | null;
}

/** 區塊 1 銷售 + 區塊 2 毛利的成本(規格 11.2)。 */
@ObjectType("LotteryOperationsSales")
export class LotteryOperationsSalesModel {
  /** 刷條碼售出(含快速銷售) */
  @Field(() => LotteryReportQtyModel)
  scan!: LotteryReportQtyModel;

  /** 手動標記(依原因分列) */
  @Field(() => [LotteryReportReasonQtyModel])
  manual!: LotteryReportReasonQtyModel[];

  /** 依張數標記售出(張數店;`refType: count_sale` 的售出,不混進手動;張數店規格 11.2) */
  @Field(() => LotteryReportQtyModel)
  countSale!: LotteryReportQtyModel;

  /** 盤點補登 */
  @Field(() => LotteryReportQtyModel)
  stocktake!: LotteryReportQtyModel;

  /** 撤銷(當下撤銷 + 撤銷售出申請完成) */
  @Field(() => LotteryReportQtyModel)
  undo!: LotteryReportQtyModel;

  /** 淨銷售 = 售出 − 撤銷 */
  @Field(() => LotteryReportQtyModel)
  net!: LotteryReportQtyModel;

  /** 區塊 2:已售張數的單張成本合計(售出 − 撤銷;沒有 `reports.show-cost` = null) */
  @Field(() => Float, { nullable: true })
  cost!: number | null;

  @Field(() => [LotteryOperationsGameSalesModel])
  games!: LotteryOperationsGameSalesModel[];
}

/** 區塊 3 兌獎:期間內登記的,狀態看期末那一刻(有效 = 期末時還沒撤銷;其中店內持有 / 已送兌;已撤銷另列)。 */
@ObjectType("LotteryOperationsRedemption")
export class LotteryOperationsRedemptionModel {
  @Field(() => LotteryReportQtyModel)
  valid!: LotteryReportQtyModel;

  @Field(() => LotteryReportQtyModel)
  inStore!: LotteryReportQtyModel;

  @Field(() => LotteryReportQtyModel)
  sent!: LotteryReportQtyModel;

  @Field(() => LotteryReportQtyModel)
  revoked!: LotteryReportQtyModel;

  /**
   * 未逐張登記的兌獎(張數店;客戶回饋 2026-12、M-1):期間內送出、期末那一刻有效的交班結帳,
   * 兌獎合計 − 期末那一刻歸在那一班的已登記(下限 0)。沒有張數 → 畫面張數欄顯示「—」;編號店 = 0。
   */
  @Field(() => Int)
  unregisteredAmount!: number;
}

/**
 * 區塊 4 庫存異動(期初 + 期初建檔 + 進貨 + 調入 − 調出 − 淨銷售 − 報廢 − 新增待查 + 待查轉回 + 遺失尋回 = 期末;
 * 核對 = 左邊 − 期末,應為 0)。待標註的跳號(拆本前)不算張數與成本。成本欄、調入 / 調出 / 在途的調貨金額
 * 沒有 `reports.show-cost` = null。
 */
@ObjectType("LotteryOperationsInventory")
export class LotteryOperationsInventoryModel {
  /** 期初庫存(期間起點那一刻:這家店、未售、在庫存或檯面) */
  @Field(() => Int)
  openingTickets!: number;

  @Field(() => Float, { nullable: true })
  openingCost!: number | null;

  /**
   * 期初建檔本數(建檔 − 作廢;期初建檔規格 5.1)。這一期沒有建檔、作廢或期初更正 → 0,畫面不顯示這一列
   * (看 `openingEntryBooks`、`openingEntryVoidBooks`、`openingEntryFixTickets` 都是 0)。
   */
  @Field(() => Int)
  openingEntryBooks!: number;

  /** 其中作廢的本數 */
  @Field(() => Int)
  openingEntryVoidBooks!: number;

  /** 期初更正的張數(改回未售、改成期初已售都算) */
  @Field(() => Int)
  openingEntryFixTickets!: number;

  /** 期初建檔張數:建檔時在手上的張 + 改回未售 − 改成期初已售 − 作廢時在手上的 */
  @Field(() => Int)
  openingEntryTickets!: number;

  /** 期初建檔成本(成本快照合計) */
  @Field(() => Float, { nullable: true })
  openingEntryCost!: number | null;

  /** 進貨本數(進貨 − 作廢) */
  @Field(() => Int)
  purchaseBooks!: number;

  /** 其中作廢的本數(進貨單作廢在作廢那天扣回) */
  @Field(() => Int)
  purchaseVoidBooks!: number;

  /** 進貨張數(標準張數;作廢扣回) */
  @Field(() => Int)
  purchaseTickets!: number;

  /** 進貨成本(單張成本合計) */
  @Field(() => Float, { nullable: true })
  purchaseCost!: number | null;

  /** 調入(依點收時間;作廢反向) */
  @Field(() => Int)
  transferInTickets!: number;

  /** 調入的成本 = 調貨金額 */
  @Field(() => Float, { nullable: true })
  transferInAmount!: number | null;

  /** 調出(依出貨時間;退回 / 駁回 / 作廢回到出貨店的反向) */
  @Field(() => Int)
  transferOutTickets!: number;

  /** 調出的原成本(調出前的單張成本合計) */
  @Field(() => Float, { nullable: true })
  transferOutCost!: number | null;

  /** 調出的調貨金額 */
  @Field(() => Float, { nullable: true })
  transferOutAmount!: number | null;

  /** 調貨損益 = 調出的調貨金額 − 原成本(跟著出貨時間) */
  @Field(() => Float, { nullable: true })
  transferGain!: number | null;

  /** 淨銷售張數(同區塊 1);成本 = 已售成本 */
  @Field(() => Int)
  salesTickets!: number;

  @Field(() => Float, { nullable: true })
  salesCost!: number | null;

  @Field(() => Int)
  scrapTickets!: number;

  @Field(() => Float, { nullable: true })
  scrapCost!: number | null;

  /** 新增待查(期間內從這家店的庫存變成待查) */
  @Field(() => Int)
  newInvestigatingTickets!: number;

  @Field(() => Float, { nullable: true })
  newInvestigatingCost!: number | null;

  /** 撤銷報廢(報廢 → 未售、位置不變;張數店規格 7.8、11.2:在撤銷的期間扣回報廢損失) */
  @Field(() => Int)
  scrapUndoTickets!: number;

  @Field(() => Float, { nullable: true })
  scrapUndoCost!: number | null;

  /**
   * 對號成本調整(張數店規格 11.2;只有成本、張數留空):對號在手上成本的變動扣掉已經跟著已售成本換掉的部分
   * (配對張接手已售時 0,差額在已售成本裡;接手待查或遺失時差額列在這裡)
   */
  @Field(() => Float, { nullable: true })
  matchCostAdjustCost!: number | null;

  /** 待查轉回(待查 → 回到這家店的庫存) */
  @Field(() => Int)
  investigateRecoveredTickets!: number;

  @Field(() => Float, { nullable: true })
  investigateRecoveredCost!: number | null;

  /** 遺失尋回(已確認遺失 → 回到這家店的庫存) */
  @Field(() => Int)
  lostRecoveredTickets!: number;

  @Field(() => Float, { nullable: true })
  lostRecoveredCost!: number | null;

  /**
   * 待標註調整(規格 11.2、第 20 章方案 A):這家店庫存要扣的待標註變了、但不是自己進出列造成的(待標註改扣在
   * 別家店 / 待查那一組),加上這家店標跳號 / 取消跳號的張(`report-pending-adjustment.ts`)
   */
  @Field(() => Int)
  pendingAdjustTickets!: number;

  @Field(() => Float, { nullable: true })
  pendingAdjustCost!: number | null;

  /** 期末庫存(期間終點那一刻) */
  @Field(() => Int)
  endingTickets!: number;

  @Field(() => Float, { nullable: true })
  endingCost!: number | null;

  /** 核對 = 期初加減各列 − 期末(0 = 對得上) */
  @Field(() => Int)
  checkTickets!: number;

  @Field(() => Float, { nullable: true })
  checkCost!: number | null;

  /** 期末在途(已出貨、期末前還沒點收;不算任何一家店的庫存,列在出貨店) */
  @Field(() => Int)
  inTransitTickets!: number;

  /** 期末在途的調貨金額 */
  @Field(() => Float, { nullable: true })
  inTransitAmount!: number | null;

  /** 期末待查(張、成本、本數) */
  @Field(() => Int)
  investigatingTickets!: number;

  @Field(() => Float, { nullable: true })
  investigatingCost!: number | null;

  @Field(() => Int)
  investigatingBooks!: number;

  /** 期末待查裡系統預設帶入的張數(待查·未對號;不列張號區段,張數店規格 11.4) */
  @Field(() => Int)
  investigatingUnmatchedTickets!: number;

  /** 期末待查的本(合計工作表依本去重複) */
  @Field(() => [ID])
  investigatingBookIds!: string[];

  /** 確認遺失(期間內待查 → 遺失;新增待查時已扣過庫存,不在加減裡) */
  @Field(() => Int)
  lostTickets!: number;

  @Field(() => Float, { nullable: true })
  lostCost!: number | null;

  /** 跳號(拆本標註 − 取消;實際不存在的張號,不在加減裡、不計成本) */
  @Field(() => Int)
  skippedTickets!: number;

  /** 淨批售(批售 − 取消批售;專案規格 21.7,放在淨銷售下面、進核對) */
  @Field(() => Int)
  wholesaleTickets!: number;

  @Field(() => Float, { nullable: true })
  wholesaleCost!: number | null;
}

/** 事後更正的一個原因類別(`redemption` 兌獎 / `stocktake` 盤點補登 / `refund` 退貨退款 / `cashCorrection` 現金更正)。 */
@ObjectType("LotteryReportPostClose")
export class LotteryReportPostCloseModel {
  @Field(() => String)
  category!: string;

  @Field(() => Int)
  count!: number;

  @Field(() => Float)
  amount!: number;
}

/** 5b 現金移動的一類(抽屜、小金庫各自的增減:+ 流入、− 流出;沖正那一筆兩端對調,自然是反向)。 */
@ObjectType("LotteryOperationsCashMovement")
export class LotteryOperationsCashMovementModel {
  /** `deposit` 投庫 / `withdraw` 出庫 / `bank_deposit` 存銀行 / `bank_withdraw` 銀行提領 / `refund` 退貨退款 / `transfer_out` 調貨支出 / `transfer_in` 調貨收入 / `wholesale_in` `wholesale_out` 批售 / `purchase_out` `purchase_in` 進貨(現金)/ `redemption_income` 兌獎入帳(現金)/ `correction` 現金更正 */
  @Field(() => String)
  type!: string;

  @Field(() => Int)
  count!: number;

  @Field(() => Float)
  drawer!: number;

  @Field(() => Float)
  vault!: number;
}

/** 區塊 5 現金:5a 差額與更正(+ 錢比帳多、− 錢比帳少)、5b 現金移動。 */
@ObjectType("LotteryOperationsCash")
export class LotteryOperationsCashModel {
  /** 期間內送出、期末那一刻有效(待審核或已核准)的交班結帳班數 */
  @Field(() => Int)
  shiftCount!: number;

  /** 其中期末時待審核的班數 */
  @Field(() => Int)
  pendingShiftCount!: number;

  /** 各班結帳差額(送出當下的差額) */
  @Field(() => Float)
  shiftDifference!: number;

  /** 期間內記的事後更正(依原因類別;對那一班抽屜應有的影響) */
  @Field(() => [LotteryReportPostCloseModel])
  postClose!: LotteryReportPostCloseModel[];

  /** 期間內送出、期末時有效的日結張數 */
  @Field(() => Int)
  dailyCloseCount!: number;

  /** 日結的小金庫差額 */
  @Field(() => Float)
  vaultDifference!: number;

  /** 5b 現金移動(固定順序;不含事後更正那幾筆) */
  @Field(() => [LotteryOperationsCashMovementModel])
  movements!: LotteryOperationsCashMovementModel[];
}

/** 銀行交易依類型合計的一列(同一類型合一列;沖正算在同一列,說明含沖正 N 筆)。 */
@ObjectType("LotteryOperationsBankType")
export class LotteryOperationsBankTypeModel {
  @Field(() => String)
  type!: string;

  /** 收的合計 */
  @Field(() => Float)
  inAmount!: number;

  /** 支的合計 */
  @Field(() => Float)
  outAmount!: number;

  /** 其中沖正的筆數 */
  @Field(() => Int)
  reversalCount!: number;
}

/** 區塊 6 銀行:這家店使用的一個帳戶。 */
@ObjectType("LotteryOperationsBankAccount")
export class LotteryOperationsBankAccountModel {
  @Field(() => ID)
  accountId!: string;

  @Field(() => String)
  label!: string;

  /** 共用(不只這家店用) */
  @Field(() => Boolean)
  shared!: boolean;

  /** 歸屬這家店的交易,依類型合計 */
  @Field(() => [LotteryOperationsBankTypeModel])
  types!: LotteryOperationsBankTypeModel[];

  /** 期末餘額(整個帳戶) */
  @Field(() => Float)
  endingBalance!: number;
}

/** 區塊 7 未結清的一種(期末那一刻的餘額)。 */
@ObjectType("LotteryOperationsOutstandingItem")
export class LotteryOperationsOutstandingItemModel {
  /**
   * `purchaseToPay` 待付進貨款 / `purchaseToRefund` 待退進貨款 / `transferToReceive` 待收調貨款 /
   * `transferToPay` 待付調貨款 / `transferPayerRefund` 調貨待退(收貨店多付)/ `transferPayeeRefund` 調貨該退(出貨店多收)
   */
  @Field(() => String)
  kind!: string;

  /** 單數 */
  @Field(() => Int)
  count!: number;

  @Field(() => Float)
  amount!: number;

  /** 單號(最多 5 張;其他的看 `count`) */
  @Field(() => [String])
  serialNos!: string[];
}

/** 區塊 7 未結清(依單據的收付現況;固定 6 種、固定順序)。 */
@ObjectType("LotteryOperationsOutstanding")
export class LotteryOperationsOutstandingModel {
  @Field(() => [LotteryOperationsOutstandingItemModel])
  items!: LotteryOperationsOutstandingItemModel[];
}

/** 跳過盤點:一種原因一列。 */
@ObjectType("LotteryOperationsSkipReason")
export class LotteryOperationsSkipReasonModel {
  @Field(() => String)
  reason!: string;

  @Field(() => Int)
  count!: number;
}

/** 期間內換盤點制度的一筆(`lottery_store_count_modes.history`)。 */
@ObjectType("LotteryOperationsCountModeChange")
export class LotteryOperationsCountModeChangeModel {
  @Field(() => GraphQLISODateTime)
  at!: Date;

  @Field(() => String)
  from!: string;

  @Field(() => String)
  to!: string;
}

/** 區塊 8 的盤點制度註記(張數店規格 11.4、第 10 節)。 */
@ObjectType("LotteryOperationsCountMode")
export class LotteryOperationsCountModeModel {
  /** 期初的盤點制度 `numbered` / `count` / `converting` */
  @Field(() => String)
  modeAtStart!: string;

  /** 期初那個制度從什麼時候開始(沒有歷程 = null) */
  @Field(() => GraphQLISODateTime, { nullable: true })
  since!: Date | null;

  /** 期末的盤點制度 */
  @Field(() => String)
  modeAtEnd!: string;

  /** 期間內換制度 */
  @Field(() => [LotteryOperationsCountModeChangeModel])
  changes!: LotteryOperationsCountModeChangeModel[];

  /** 期間內補點編號核准的時間(「補點編號次數」) */
  @Field(() => [GraphQLISODateTime])
  renumberAts!: Date[];

  /** 距上次補點編號幾天(期末 − 上次核准;沒補點過 = null) */
  @Field(() => Int, { nullable: true })
  daysSinceRenumber!: number | null;

  /** 月底未補點編號的已關帳月份(`YYYY-MM`;關帳被放行或設「只提醒」的店,第 10 節) */
  @Field(() => [String])
  monthEndUnrenumbered!: string[];
}

/** 區塊 8 的期初建檔註記。 */
@ObjectType("LotteryOperationsOpeningEntry")
export class LotteryOperationsOpeningEntryModel {
  /** 第一本建檔的時間 */
  @Field(() => GraphQLISODateTime)
  startedAt!: Date;

  /** 期初建檔結束的時間;期末還沒結束 = null(「進行中」) */
  @Field(() => GraphQLISODateTime, { nullable: true })
  closedAt!: Date | null;
}

/** 區塊 8 註記。 */
@ObjectType("LotteryOperationsNotes")
export class LotteryOperationsNotesModel {
  @Field(() => [LotteryOperationsSkipReasonModel])
  skippedStocktakes!: LotteryOperationsSkipReasonModel[];

  /** 有沒盤完的本的盤點次數(盤點單數) */
  @Field(() => Int)
  uncountedStocktakes!: number;

  /** 那些盤點單沒盤的本數合計(報表標示「N 本未盤」) */
  @Field(() => Int)
  uncountedBooks!: number;

  /** 期間內送出交班結帳、到期末那一刻還沒被日結涵蓋計算的班 */
  @Field(() => Int)
  uncoveredShifts!: number;

  /** 那些班的名稱(最多 5 個) */
  @Field(() => [String])
  uncoveredShiftLabels!: string[];

  /** 前期更正:期間內記的、指向已關帳月份的更正 */
  @Field(() => Int)
  priorPeriodCount!: number;

  @Field(() => Float)
  priorPeriodAmount!: number;

  /** 期間涵蓋、尚未關帳的月份(`YYYY-MM`) */
  @Field(() => [String])
  openMonths!: string[];

  /** 張數店的盤點制度與補點編號(期間內一直是編號店 = null,畫面不變;張數店規格 11.4) */
  @Field(() => LotteryOperationsCountModeModel, { nullable: true })
  countMode!: LotteryOperationsCountModeModel | null;

  /**
   * 期初建檔(期初建檔規格 5.1 區塊 8):「這家店 MM/DD 開始期初建檔;MM/DD 結束」(還沒結束 = 進行中)。
   * 到期末還沒建過任何一本 = null(不顯示)。
   */
  @Field(() => LotteryOperationsOpeningEntryModel, { nullable: true })
  openingEntry!: LotteryOperationsOpeningEntryModel | null;
}

/** 一家店實際用的期間(對齊日結時逐店不同)。 */
@ObjectType("LotteryReportStorePeriod")
export class LotteryReportStorePeriodModel {
  @Field(() => ID)
  orgId!: string;

  @Field(() => GraphQLISODateTime)
  from!: Date;

  @Field(() => GraphQLISODateTime)
  to!: Date;

  /** `period` 照選的期間 / `dailyClose` 對齊日結 / `fullDay` 要對齊但當天沒有日結,改用整天 */
  @Field(() => String)
  alignment!: string;
}

/** 營運報表的一家店。 */
@ObjectType("LotteryOperationsStore")
export class LotteryOperationsStoreModel {
  @Field(() => ID)
  orgId!: string;

  @Field(() => LotteryReportStorePeriodModel)
  period!: LotteryReportStorePeriodModel;

  /**
   * 這一期含估算(張數店規格 11.1):有未對號的事件、到期末沒有補點編號核准晚於最後一筆 → 逐本銷售、已售成本、
   * 毛利、期末庫存成本是估算(張數與現金一定精確)
   */
  @Field(() => Boolean)
  estimated!: boolean;

  @Field(() => LotteryOperationsSalesModel)
  sales!: LotteryOperationsSalesModel;

  @Field(() => LotteryOperationsRedemptionModel)
  redemption!: LotteryOperationsRedemptionModel;

  @Field(() => LotteryOperationsInventoryModel)
  inventory!: LotteryOperationsInventoryModel;

  @Field(() => LotteryOperationsCashModel)
  cash!: LotteryOperationsCashModel;

  @Field(() => [LotteryOperationsBankAccountModel])
  bankAccounts!: LotteryOperationsBankAccountModel[];

  /** 客戶代墊款(專案規格 10.5、11.2;客戶回饋 2026-12) */
  @Field(() => LotteryOperationsCustomerAdvancesModel)
  customerAdvances!: LotteryOperationsCustomerAdvancesModel;

  /** 銀未兌(客戶回饋 2026-12 B9) */
  @Field(() => LotteryOperationsUnredeemedPrizesModel)
  unredeemedPrizes!: LotteryOperationsUnredeemedPrizesModel;

  /** 交班申報(電腦型、運彩、客戶代墊款;客戶回饋 2026-12 X7) */
  @Field(() => LotteryOperationsShiftDeclaredModel)
  shiftDeclared!: LotteryOperationsShiftDeclaredModel;

  @Field(() => LotteryOperationsOutstandingModel)
  outstanding!: LotteryOperationsOutstandingModel;

  @Field(() => LotteryOperationsNotesModel)
  notes!: LotteryOperationsNotesModel;

  /** 2b 批售(與區塊 4 的期末批售中;專案規格 21.7) */
  @Field(() => LotteryOperationsWholesaleModel)
  wholesale!: LotteryOperationsWholesaleModel;
}

/** 營運報表(規格 11.2;分店最多 50 家)。 */
@ObjectType("LotteryOperationsReport")
export class LotteryOperationsReportModel {
  /** 最後一個已關帳月份(`YYYY-MM`);沒關過 = null */
  @Field(() => String, { nullable: true })
  closedThrough!: string | null;

  /** 操作者有沒有 `reports.show-cost`(成本欄是 null 時區分「沒權限」與「沒有資料」) */
  @Field(() => Boolean)
  canShowCost!: boolean;

  @Field(() => [LotteryOperationsStoreModel])
  stores!: LotteryOperationsStoreModel[];
}

/** 條件畫面:各店實際期間 + 已關帳到哪(RE-01 對齊日結的逐店期間、RE-03 月份的已關帳 / 尚未關帳)。 */
@ObjectType("LotteryReportPeriods")
export class LotteryReportPeriodsModel {
  @Field(() => String, { nullable: true })
  closedThrough!: string | null;

  @Field(() => [LotteryReportStorePeriodModel])
  stores!: LotteryReportStorePeriodModel[];
}
