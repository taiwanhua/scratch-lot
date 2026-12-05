import {
  Field,
  GraphQLISODateTime,
  ID,
  InputType,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { LotteryReceiptLinksModel } from "../../store/models/lottery-store.model";

/** 選項(id + 顯示名)。 */
@ObjectType("LotteryPurchaseOption")
export class LotteryPurchaseOptionModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  label!: string;
}

/** 甲類的受託人(新增頁:本人批購 = 否時選)。 */
@ObjectType("LotteryPurchaseTrustee")
export class LotteryPurchaseTrusteeModel {
  @Field(() => ID)
  dealerId!: string;

  @Field(() => ID)
  id!: string;

  @Field(() => String)
  label!: string;
}

/** 販售中的遊戲(新增頁刷條碼帶入:整本金額、張數、預設批購金額率)。 */
@ObjectType("LotteryPurchaseGame")
export class LotteryPurchaseGameModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  name!: string;

  @Field(() => Int)
  unitPrice!: number;

  @Field(() => Int)
  ticketsPerBook!: number;

  @Field(() => Int)
  bookPrice!: number;

  @Field(() => Int)
  defaultRate!: number;
}

/** 待購買的叫貨單(同一家分店)與它每個遊戲叫了幾本。 */
@ObjectType("LotteryPurchaseRequisitionLine")
export class LotteryPurchaseRequisitionLineModel {
  @Field(() => ID)
  gameId!: string;

  @Field(() => Int)
  books!: number;
}

@ObjectType("LotteryPurchaseRequisition")
export class LotteryPurchaseRequisitionModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String, { nullable: true })
  serialNo!: string | null;

  @Field(() => [LotteryPurchaseRequisitionLineModel])
  lines!: LotteryPurchaseRequisitionLineModel[];
}

/** 進貨分店某個遊戲的預計要給本數與已給、在途(新增頁「超過預計要給本數只警告」;規格 7.6)。 */
@ObjectType("LotteryPurchaseAllocation")
export class LotteryPurchaseAllocationModel {
  @Field(() => ID)
  gameId!: string;

  /** 預計要給本數;沒設定 = null(不警告)。 */
  @Field(() => Int, { nullable: true })
  plannedBooks!: number | null;

  /** 已給(整本)。 */
  @Field(() => Int)
  givenBooks!: number;

  /** 在途本數(叫貨單待購買 + 進貨 / 調貨還沒點收)。 */
  @Field(() => Int)
  inTransitBooks!: number;
}

/** 新增頁的選項(規格 8.2 單頭):依進貨分店。 */
@ObjectType("LotteryPurchaseOptions")
export class LotteryPurchaseOptionsModel {
  /** 營業中的甲類。 */
  @Field(() => [LotteryPurchaseOptionModel])
  dealers!: LotteryPurchaseOptionModel[];

  /** 甲類啟用中的受託人。 */
  @Field(() => [LotteryPurchaseTrusteeModel])
  trustees!: LotteryPurchaseTrusteeModel[];

  /** 扣款帳戶:使用中、使用組織包含進貨分店。 */
  @Field(() => [LotteryPurchaseOptionModel])
  accounts!: LotteryPurchaseOptionModel[];

  /** 這家分店待購買的叫貨單。 */
  @Field(() => [LotteryPurchaseRequisitionModel])
  requisitions!: LotteryPurchaseRequisitionModel[];

  /** 販售中的遊戲。 */
  @Field(() => [LotteryPurchaseGameModel])
  games!: LotteryPurchaseGameModel[];

  /** 進貨分店每個販售中遊戲的預計要給本數 / 已給 / 在途。 */
  @Field(() => [LotteryPurchaseAllocationModel])
  allocations!: LotteryPurchaseAllocationModel[];

  /**
   * 能不能加零散列(r6 起才有進貨方式與張號欄):編輯中的單綁的版次沒有這兩欄(r5 以前的草稿 / 退回單,
   * 表單引擎不升級有流程的單)→ false,畫面只給整本;新增 = 表單現在的版次。
   */
  @Field(() => Boolean)
  scatteredAllowed!: boolean;

  /**
   * 能不能選扣款來源 = 進貨分店的小金庫(r7 起才有扣款來源欄;規格 8.2,2026-12-06):編輯中的單綁的版次沒有
   * 這欄(r6 以前的草稿 / 退回單)→ false,畫面只給銀行帳戶。
   */
  @Field(() => Boolean)
  vaultPaymentAllowed!: boolean;

  /** 進貨分店小金庫此刻能拿的錢(應有 − 審核中日結要存入銀行的錢;同出庫的守門);新增頁選小金庫時顯示。 */
  @Field(() => Int)
  vaultAvailable!: number;
}

/** 零散列的一個問題(新增頁加列時查;Figma PU-05-3)。 */
@ObjectType("LotteryPurchaseScatteredProblem")
export class LotteryPurchaseScatteredProblemModel {
  @Field(() => String)
  rowId!: string;

  /** `whole_exists` 整本已在系統 / `overlap` 張號重疊 / `dealer_mismatch` 之前由別位甲類進貨。 */
  @Field(() => String)
  kind!: string;

  /** 重疊的張號。 */
  @Field(() => [String])
  ticketNos!: string[];

  /** 重疊的其他有效進貨單單號。 */
  @Field(() => [String])
  serialNos!: string[];

  /** 整本已在系統:這本的所在分店名稱。 */
  @Field(() => String, { nullable: true })
  storeName!: string | null;

  /** 甲類不同:這本之前的批購甲類名稱。 */
  @Field(() => String, { nullable: true })
  dealerName!: string | null;
}

@InputType()
export class LotteryPurchaseScatteredLineInput {
  @Field(() => String)
  rowId!: string;

  @Field(() => ID)
  gameId!: string;

  /** 6 或 7 位本號。 */
  @Field(() => String)
  bookNo!: string;

  /** 這段的張號(三位數字串)。 */
  @Field(() => [String])
  ticketNos!: string[];
}

@InputType()
export class LotteryPurchaseScatteredChecksInput {
  @Field(() => ID)
  orgId!: string;

  /** 編輯中的那張(不和自己比);新增 = 缺席。 */
  @Field(() => ID, { nullable: true })
  submissionId?: string | null;

  /** 單頭的批購甲類;還沒選 = 缺席(甲類不同就一律擋)。 */
  @Field(() => ID, { nullable: true })
  dealerId?: string | null;

  @Field(() => [LotteryPurchaseScatteredLineInput])
  lines!: LotteryPurchaseScatteredLineInput[];
}

/** 點收區塊的一本(明細一列)。 */
@ObjectType("LotteryPurchaseReceivingRow")
export class LotteryPurchaseReceivingRowModel {
  @Field(() => String)
  rowId!: string;

  /** 進貨方式:`whole` 整本 / `scattered` 零散(r6;舊版次的列 = 整本)。 */
  @Field(() => String)
  mode!: string;

  /** 7 位本號(顯示時開頭 0 去掉)。 */
  @Field(() => String)
  bookNo!: string;

  @Field(() => Int)
  lastTicketNo!: number;

  /** 零散列的張號區段(例 `061-100`、單張 `071`);整本列 = null。 */
  @Field(() => String, { nullable: true })
  ticketNos!: string | null;

  @Field(() => Int)
  tickets!: number;

  @Field(() => Int)
  bookPrice!: number;

  @Field(() => Int)
  rate!: number;

  @Field(() => Int)
  amount!: number;

  @Field(() => Boolean)
  received!: boolean;

  @Field(() => GraphQLISODateTime, { nullable: true })
  receivedAt!: Date | null;

  /** 點收批次([完成這次點收] 時給);還沒完成這一次或舊資料 = null。 */
  @Field(() => ID, { nullable: true })
  batchId!: string | null;
}

/** 一次點收(按一次 [完成這次點收]):進貨點收單照它印、補印照它重排版。 */
@ObjectType("LotteryPurchaseReceivingBatch")
export class LotteryPurchaseReceivingBatchModel {
  @Field(() => ID)
  batchId!: string;

  /** 第幾次點收(依完成時間,從 1 起)。 */
  @Field(() => Int)
  no!: number;

  @Field(() => GraphQLISODateTime)
  completedAt!: Date;

  /** 這一次點收的列。 */
  @Field(() => [String])
  rowIds!: string[];
}

/** 點收區塊的一組(同一個遊戲)。 */
@ObjectType("LotteryPurchaseReceivingGroup")
export class LotteryPurchaseReceivingGroupModel {
  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  @Field(() => Int)
  unitPrice!: number;

  /** 從叫貨單帶入時叫了幾本;沒有叫貨單 / 叫貨單沒有這個遊戲 = null。 */
  @Field(() => Int, { nullable: true })
  requestedBooks!: number | null;

  /** 已點收幾本。 */
  @Field(() => Int)
  receivedBooks!: number;

  @Field(() => Int)
  subtotal!: number;

  @Field(() => [LotteryPurchaseReceivingRowModel])
  rows!: LotteryPurchaseReceivingRowModel[];
}

/** 進貨單檢視頁的點收區塊(規格 8.2、8.3)。 */
@ObjectType("LotteryPurchaseReceiving")
export class LotteryPurchaseReceivingModel {
  @Field(() => ID)
  submissionId!: string;

  /** 操作者現在能不能點收:單據在審核中,而且點收任務在他手上。 */
  @Field(() => Boolean)
  canReceive!: boolean;

  @Field(() => Int)
  receivedCount!: number;

  @Field(() => Int)
  totalCount!: number;

  /** 進度分開寫「整本 X / M、零散 Y 張」(P14):整本列已點收 / 全部。 */
  @Field(() => Int)
  wholeReceivedCount!: number;

  @Field(() => Int)
  wholeTotalCount!: number;

  /** 零散列已點收的張數 / 全部張數。 */
  @Field(() => Int)
  scatteredReceivedTickets!: number;

  @Field(() => Int)
  scatteredTotalTickets!: number;

  @Field(() => [LotteryPurchaseReceivingGroupModel])
  groups!: LotteryPurchaseReceivingGroupModel[];

  /** 每一次點收(依完成時間由舊到新)。 */
  @Field(() => [LotteryPurchaseReceivingBatchModel])
  batches!: LotteryPurchaseReceivingBatchModel[];
}

/** 點收一本的結果。 */
@ObjectType("ReceiveLotteryPurchaseBookPayload")
export class ReceiveLotteryPurchaseBookPayload {
  /** 點收的那一列。 */
  @Field(() => String)
  rowId!: string;

  @Field(() => LotteryPurchaseReceivingModel)
  receiving!: LotteryPurchaseReceivingModel;
}

/** 列表的點收進度與結算(規格 8.2 列表欄位)。 */
@ObjectType("LotteryPurchaseProgress")
export class LotteryPurchaseProgressModel {
  @Field(() => ID)
  purchaseId!: string;

  @Field(() => Int)
  receivedCount!: number;

  @Field(() => Int)
  totalCount!: number;

  /** 結算:`to_pay` 待付 / `to_refund` 待退;已結清或不參與收付 = null。 */
  @Field(() => String, { nullable: true })
  settlementKind!: string | null;

  @Field(() => Int)
  settlementAmount!: number;

  /** 參與收付(送出之後、沒有駁回 / 作廢)。 */
  @Field(() => Boolean)
  inSettlement!: boolean;
}

/** 甲類詳情「批購紀錄」的一列(有效進貨單)。 */
@ObjectType("LotteryDealerPurchase")
export class LotteryDealerPurchaseModel {
  @Field(() => ID)
  purchaseId!: string;

  @Field(() => String, { nullable: true })
  serialNo!: string | null;

  /** 進貨分店名稱(單上的值)。 */
  @Field(() => String)
  branchName!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  purchaseDate!: Date | null;

  @Field(() => Boolean)
  selfPurchase!: boolean;

  /** 受託人名稱(本人批購 = 空)。 */
  @Field(() => String, { nullable: true })
  trusteeName!: string | null;

  /** 整本列的本數。 */
  @Field(() => Int)
  books!: number;

  /** 零散列的張數(畫面「3 本 + 40 張」;沒有零散列 = 0)。 */
  @Field(() => Int)
  scatteredTickets!: number;

  @Field(() => Int)
  purchaseTotal!: number;

  @Field(() => String)
  status!: string;
}

/** [完成這次點收] 的結果。 */
@ObjectType("CompleteLotteryPurchaseReceivingPayload")
export class CompleteLotteryPurchaseReceivingPayload {
  /** 這一次的點收批次;這一次沒有可以收進批次的列(都已在別的批次)= null,不印 */
  @Field(() => LotteryPurchaseReceivingBatchModel, { nullable: true })
  batch!: LotteryPurchaseReceivingBatchModel | null;

  @Field(() => LotteryPurchaseReceivingModel)
  receiving!: LotteryPurchaseReceivingModel;

  /**
   * 單據 QR code 的頁面路由(依模組樹,同 `lotteryReceiptLinks`):和寫入同一次請求帶回,
   * 交易後的自動列印不必再查一次;路由是 null(模組停用、沒有 route)→ 照樣印,不印 QR
   */
  @Field(() => LotteryReceiptLinksModel)
  receiptLinks!: LotteryReceiptLinksModel;
}

@InputType()
export class CompleteLotteryPurchaseReceivingInput {
  @Field(() => ID)
  submissionId!: string;

  /** 「這一次」點收的列(畫面記的:上次 [完成這次點收] 或打開頁面之後點收的)。 */
  @Field(() => [String])
  rowIds!: string[];
}

@InputType()
export class ReceiveLotteryPurchaseBookInput {
  @Field(() => ID)
  submissionId!: string;

  /** 刷到的碼(背面編號 / 正面編號 / 正面條碼;刷這本的最後一張)。 */
  @Field(() => String)
  code!: string;

  /**
   * 選的遊戲(正面的碼對到單上好幾款遊戲同本號時,畫面請操作者選;背面編號不看)。
   * 缺席 / null = 沒選:對到好幾款遊戲 → `PURCHASE_SCAN_AMBIGUOUS_GAME`。
   */
  @Field(() => ID, { nullable: true })
  gameId?: string | null;

  /**
   * 零散列先刷的那一端(上一次回 `PURCHASE_SCATTERED_END` 的碼):這次刷另一端時一起送,兩端都對才點收。
   * 缺席 / null = 沒有在等的一端。
   */
  @Field(() => String, { nullable: true })
  pairCode?: string | null;
}
