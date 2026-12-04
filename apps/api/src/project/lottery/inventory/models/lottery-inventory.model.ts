import {
  Field,
  Float,
  GraphQLISODateTime,
  ID,
  Int,
  ObjectType,
} from "@nestjs/graphql";

/** 名稱參照(分店、收銀點、經銷商、使用者)。 */
@ObjectType("LotteryInventoryRef")
export class LotteryInventoryRefModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  name!: string;
}

/** 一家分店持有這本的張數(不算跳號)。 */
@ObjectType("LotteryInventoryHolding")
export class LotteryInventoryHoldingModel {
  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  @Field(() => Int)
  count!: number;

  /**
   * 合格銷售(這家店):`qualified` 合格 / `unqualified` 不合格 / `unknown` 不確定(分店沒對應乙類,或本沒有批購甲類)。
   * 依現在的關係,不看經銷商狀態。
   */
  @Field(() => String)
  saleEligibility!: string;

  /** 入庫時間:這本在這家店的張最早一次進到這家店(進貨點收、調貨點收、期初建檔);找不到 = null。 */
  @Field(() => GraphQLISODateTime, { nullable: true })
  stockedAt!: Date | null;

  /** 已入庫天數(租戶時區的日曆天);沒有入庫時間 = null。 */
  @Field(() => Int, { nullable: true })
  stockedDays!: number | null;
}

/**
 * 庫存分頁的一本(以本為單位;規格 7.3)。剩餘 / 總張數讀本上的張數欄位,`holdings` 是各分店的未售張數。
 * `state` = 顯示狀態(`BOOK_DISPLAY_STATES`:已撤銷 / 未拆 / 檯面中 / 庫存中 / 在途 / 待查 / 遺失 / 已報廢 / 已批售 / 售完)。
 */
@ObjectType("LotteryInventoryBook")
export class LotteryInventoryBookModel {
  @Field(() => ID)
  id!: string;

  /** 本編號 `5164-0056527`。 */
  @Field(() => String)
  bookKey!: string;

  /** 本號 7 位。 */
  @Field(() => String)
  bookNo!: string;

  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  /** 面額(單張金額)。 */
  @Field(() => Int)
  unitPrice!: number;

  @Field(() => Int)
  standardTickets!: number;

  @Field(() => String)
  firstTicketNo!: string;

  @Field(() => String)
  lastTicketNo!: string;

  /** 所在分店。 */
  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  /** 各分店持有張數(拆開的本顯示「台北 70 / 新竹 30」)。 */
  @Field(() => [LotteryInventoryHoldingModel])
  holdings!: LotteryInventoryHoldingModel[];

  /** 剩餘(未售)張數。 */
  @Field(() => Int)
  remainingCount!: number;

  /**
   * 這本的未對號張數(已售·未對號、待查·遺失·未對號;不算在剩餘裡)。大於 0 → 逐本剩餘是估算,本的詳情頁首
   * 「剩 N 張(估算,含未對號 X 張)」、庫存列表「約」(張數店規格 13.2)
   */
  @Field(() => Int)
  unmatchedCount!: number;

  /** 總張數(不算跳號)。 */
  @Field(() => Int)
  totalCount!: number;

  /** 待標註張數(還沒標的跳號)。 */
  @Field(() => Int)
  pendingSkipCount!: number;

  /**
   * 未進貨張數(零散本還沒進的張;不算總張數、剩餘)。> 0 = 零散本:狀態旁標「零散 總張數 / 標準張數」,
   * 不能整本批售、整本調貨。
   */
  @Field(() => Int)
  notPurchasedCount!: number;

  /** 更正跳號時改完要等於的張數 = 迄號 − 標準張數。 */
  @Field(() => Int)
  requiredSkipCount!: number;

  @Field(() => [String])
  skippedTicketNos!: string[];

  @Field(() => String)
  state!: string;

  /** 已批售的本賣給哪個批售客戶;沒批售或看不到批售單 = null */
  @Field(() => String, { nullable: true })
  wholesaleCustomerName!: string | null;

  /** `normal` / `revoked`(進貨單作廢)。 */
  @Field(() => String)
  status!: string;

  /** 批購日。 */
  /** 遊戲的停售日。 */
  @Field(() => GraphQLISODateTime, { nullable: true })
  discontinuedAt!: Date | null;

  /** 停售日的狀態(同遊戲列表):`expiring` 即將停售 / `expired` 已過停售日 / `ok`;只在遊戲販售中時標。 */
  @Field(() => String)
  discontinuedState!: string;

  /** 距停售日幾天(今天 = 0,已過為負數);沒有停售日 = null。 */
  @Field(() => Int, { nullable: true })
  daysToDiscontinued!: number | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  purchasedAt!: Date | null;

  /** 批購甲類(名稱 = 「姓名 #證號」)。 */
  @Field(() => LotteryInventoryRefModel, { nullable: true })
  purchaseDealer!: LotteryInventoryRefModel | null;

  /**
   * 來源:`purchase` 進貨 / `opening` 期初建檔(期初建檔規格 5.3:批購日、批購甲類顯示「導入前既有」,
   * 本的詳情來源卡寫「期初建檔 · 建檔人 · 時間」)。
   */
  @Field(() => String)
  source!: string;

  /** 期初建檔的時間;進貨的本 = null。 */
  @Field(() => GraphQLISODateTime, { nullable: true })
  openingAt!: Date | null;

  /** 期初建檔人;進貨的本 = null。 */
  @Field(() => LotteryInventoryRefModel, { nullable: true })
  openedBy!: LotteryInventoryRefModel | null;
}

@ObjectType("LotteryInventoryBooksPayload")
export class LotteryInventoryBooksPayload {
  @Field(() => [LotteryInventoryBookModel])
  items!: LotteryInventoryBookModel[];

  /** 符合篩選的總本數(分頁前)。 */
  @Field(() => Int)
  totalCount!: number;

  @Field(() => Int)
  page!: number;

  @Field(() => Int)
  pageSize!: number;
}

/** 本的詳情頁的一張(格子與選張用;`version` 給尋回 / 報廢的條件更新)。 */
@ObjectType("LotteryInventoryTicket")
export class LotteryInventoryTicketModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  ticketNo!: string;

  /** `unsold` / `sold` / `skipped` / `scrapped` / `investigating` / `lost` / `wholesaled` / `not_purchased`。 */
  @Field(() => String)
  status!: string;

  /** `stock` / `counter` / `in_transit`。 */
  @Field(() => String)
  locationKind!: string;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  cashPoint!: LotteryInventoryRefModel | null;

  /** 目前所在分店。 */
  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  /** 責任分店(待查或遺失時)。 */
  @Field(() => LotteryInventoryRefModel, { nullable: true })
  responsibleOrg!: LotteryInventoryRefModel | null;

  /** 被單據鎖定(調貨中 / 批售中 / 撤銷審核中)。 */
  @Field(() => Boolean)
  locked!: boolean;

  /** 鎖定來源(`TICKET_LOCK_REF_TYPES`);沒鎖 = null。 */
  @Field(() => String, { nullable: true })
  lockRefType!: string | null;

  /**
   * 操作者能不能操作這張(尋回、報廢、更正跳號):這張的所在分店在操作者的可見範圍內。
   * 不能操作的張在本的詳情頁顯示成「其他分店」、不能選。
   */
  @Field(() => Boolean)
  operable!: boolean;

  /** 導入前已賣出(期初已售:已售、`soldSource = opening`;期初建檔規格 2.2) */
  @Field(() => Boolean)
  openingSold!: boolean;

  @Field(() => Int)
  version!: number;

  /**
   * 未對號(張數店:狀態是系統預設帶入的;張數店規格 5.1)。更正跳號時張數店可以選這種已售 / 待查 / 遺失·未對號
   * 當「手上沒有的那張」(7.10)。
   */
  @Field(() => Boolean)
  unmatched!: boolean;
}

/** 張在哪裡:分店 + 位置 + 收銀點。 */
@ObjectType("LotteryInventoryPlace")
export class LotteryInventoryPlaceModel {
  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  @Field(() => String)
  locationKind!: string;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  cashPoint!: LotteryInventoryRefModel | null;
}

/** 「所在」卡:未售的張依地方分組(例:中山店 · 店內櫃台 #066–100)。 */
@ObjectType("LotteryInventoryLocation")
export class LotteryInventoryLocationModel {
  @Field(() => LotteryInventoryPlaceModel)
  place!: LotteryInventoryPlaceModel;

  @Field(() => [String])
  ticketNos!: string[];
}

/**
 * 事件時間軸的一列:同一時間、同一類型、同一人 / 單據、同一個從 → 到的張合成一列(例:移櫃 #041–065)。
 * 單據顯示 `refSerialNo`(找不到單號時只有 `refType`)。
 */
/** 對號互換的另一張(張號;在別本時帶本號)。 */
@ObjectType("LotteryInventoryMatchPartner")
export class LotteryInventoryMatchPartnerModel {
  @Field(() => String)
  ticketNo!: string;

  /** 另一張在別本時的本號(同本 = null) */
  @Field(() => String, { nullable: true })
  bookNo!: string | null;
}

@ObjectType("LotteryInventoryEvent")
export class LotteryInventoryEventModel {
  @Field(() => GraphQLISODateTime)
  at!: Date;

  /** 張數事件類型(`@repo/domain/project/lottery` 的 `TICKET_EVENT_TYPES`)。 */
  @Field(() => String)
  type!: string;

  /** 「拆本」事件但不是第一次(本的 `firstOpenedAt` 之後):時間軸寫「上檯面」。 */
  @Field(() => Boolean)
  reopen!: boolean;

  @Field(() => [String])
  ticketNos!: string[];

  /** 這一列是不是整本(所有張都在)。 */
  @Field(() => Boolean)
  wholeBook!: boolean;

  @Field(() => LotteryInventoryPlaceModel, { nullable: true })
  from!: LotteryInventoryPlaceModel | null;

  @Field(() => LotteryInventoryPlaceModel)
  to!: LotteryInventoryPlaceModel;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  by!: LotteryInventoryRefModel | null;

  @Field(() => String, { nullable: true })
  refType!: string | null;

  @Field(() => ID, { nullable: true })
  refId!: string | null;

  @Field(() => String, { nullable: true })
  refSerialNo!: string | null;

  @Field(() => String, { nullable: true })
  reasonKey!: string | null;

  @Field(() => String, { nullable: true })
  reasonNote!: string | null;

  /**
   * 跨班更正「前期更正,屬於 X 班」的 X(班次的顯示名稱):撤銷和原售出不在同一班 → 原售出那一班;
   * 盤點補登的事後更正 → 它指向的班;都不是 = null。
   */
  @Field(() => String, { nullable: true })
  correctionOfShift!: string | null;

  /**
   * 對號(`match`,張數店規格 13.2「對號 #041 ↔ #042」):互換的另一張;它在別本時帶那本的本號(同本 = null)。
   * 兩張都在這本時只列一筆。其他事件 = null
   */
  @Field(() => LotteryInventoryMatchPartnerModel, { nullable: true })
  matchPartner!: LotteryInventoryMatchPartnerModel | null;

  /** 批售、取消批售的買方(批售客戶);看不到批售單或其他事件 = null */
  @Field(() => String, { nullable: true })
  customerName!: string | null;

  /** 取消批售:作廢原因的選項文字(記在批售單上);沒設作廢原因類別、看不到批售單或其他事件 = null */
  @Field(() => String, { nullable: true })
  voidReasonLabel!: string | null;
}

/** 來源:進貨單 / 調貨單(調入)/ 批售單。 */
@ObjectType("LotteryInventorySource")
export class LotteryInventorySourceModel {
  /** `purchase` 進貨 / `transfer_in` 調入 / `wholesale` 批售(張數事件類型)。 */
  @Field(() => String)
  type!: string;

  @Field(() => ID, { nullable: true })
  refId!: string | null;

  @Field(() => String, { nullable: true })
  refSerialNo!: string | null;

  /** 單據的事件時間;批售中(還沒出貨)= null */
  @Field(() => GraphQLISODateTime, { nullable: true })
  at!: Date | null;

  @Field(() => [String])
  ticketNos!: string[];

  /** 批售單:`reviewing` 審核中(鎖住)/ `shipped` 已出貨 / `voided` 已作廢;其他來源 = null */
  @Field(() => String, { nullable: true })
  wholesaleState!: string | null;

  /** 批售單的買方(批售客戶);看不到批售單或其他來源 = null */
  @Field(() => String, { nullable: true })
  customerName!: string | null;
}

/** 零散本的一批進貨(點收紀錄記的這一批;Figma IN-03-7 成本卡)。 */
@ObjectType("LotteryInventoryCostBatch")
export class LotteryInventoryCostBatchModel {
  /** 進貨單 id。 */
  @Field(() => ID)
  refId!: string;

  @Field(() => String, { nullable: true })
  refSerialNo!: string | null;

  /** 這一批的張號(三位數字串,由小到大)。 */
  @Field(() => [String])
  ticketNos!: string[];

  @Field(() => Int)
  rate!: number;

  /** 這一批的批購金額(成本)。 */
  @Field(() => Int)
  cost!: number;
}

/** 成本(要 `inventory.show-cost`)。 */
@ObjectType("LotteryInventoryCost")
export class LotteryInventoryCostModel {
  /** 批購金額率(整數 %;零散本 = 第一批)。 */
  @Field(() => Int)
  rate!: number;

  /** 成本(零散本 = 各批加總)。 */
  @Field(() => Int)
  cost!: number;

  /** 單張成本(整本 = 成本 ÷ 標準張數;零散本 = 各批成本加總 ÷ 進貨張數(平均);顯示時四捨五入)。 */
  @Field(() => Float)
  unitCost!: number;

  /** 零散本的每一批(由舊到新;作廢的批不列);整本 = 空。兩批以上畫面逐批列。 */
  @Field(() => [LotteryInventoryCostBatchModel])
  batches!: LotteryInventoryCostBatchModel[];
}

/** 整本都待查 / 遺失時的狀態列(最近一筆待查 / 遺失事件)。 */
@ObjectType("LotteryInventoryInvestigation")
export class LotteryInventoryInvestigationModel {
  /** `investigating` / `lost`。 */
  @Field(() => String)
  status!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  at!: Date | null;

  @Field(() => String, { nullable: true })
  refType!: string | null;

  @Field(() => String, { nullable: true })
  refSerialNo!: string | null;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  responsibleOrg!: LotteryInventoryRefModel | null;
}

/** 本的詳情頁上的按鈕(api 依權限算好,元件只讀)。 */
@ObjectType("LotteryInventoryBookAbilities")
export class LotteryInventoryBookAbilitiesModel {
  /** `inventory.mark-skipped` 且這本有跳號。 */
  @Field(() => Boolean)
  canCorrectSkips!: boolean;

  /** [標跳號]:有 `inventory.mark-skipped`、還有待標註、有自己範圍內沒被鎖的未售張。 */
  @Field(() => Boolean)
  canMarkSkips!: boolean;

  /** [改成跳號](M-4):有 `inventory.mark-skipped`、有自己範圍內的未進貨張(零散本)。 */
  @Field(() => Boolean)
  canSkipNotPurchased!: boolean;

  @Field(() => Boolean)
  canRecover!: boolean;

  @Field(() => Boolean)
  canScrap!: boolean;

  /** 這本拆過(`firstOpenedAt` ≠ null);沒拆過的本不能報廢(張數店規格 7.8,Figma IN-03-2a)。 */
  @Field(() => Boolean)
  bookOpened!: boolean;

  @Field(() => Boolean)
  canShowCost!: boolean;

  /** 期初更正(`inventory.opening`,只有期初建檔的本;改成導入前已賣出另看分店還在建檔,期初建檔規格 4.1) */
  @Field(() => Boolean)
  canFixOpening!: boolean;
}

/** 本的詳情(`inventory.book-page`;規格 7.3)。 */
@ObjectType("LotteryInventoryBookDetail")
export class LotteryInventoryBookDetailModel {
  @Field(() => LotteryInventoryBookModel)
  book!: LotteryInventoryBookModel;

  /** 這本所在分店的盤點制度是張數店或轉換中(頁首「剩 N 張(批售中,不能賣)」) */
  @Field(() => Boolean)
  countStore!: boolean;

  @Field(() => [LotteryInventoryTicketModel])
  tickets!: LotteryInventoryTicketModel[];

  @Field(() => [LotteryInventoryLocationModel])
  locations!: LotteryInventoryLocationModel[];

  @Field(() => [LotteryInventoryEventModel])
  events!: LotteryInventoryEventModel[];

  @Field(() => [LotteryInventorySourceModel])
  sources!: LotteryInventorySourceModel[];

  /** 沒有 `inventory.show-cost` → null。 */
  @Field(() => LotteryInventoryCostModel, { nullable: true })
  cost!: LotteryInventoryCostModel | null;

  /** 整本(可用的張)都待查或遺失 → 狀態列;否則 null。 */
  @Field(() => LotteryInventoryInvestigationModel, { nullable: true })
  investigation!: LotteryInventoryInvestigationModel | null;

  @Field(() => LotteryInventoryBookAbilitiesModel)
  abilities!: LotteryInventoryBookAbilitiesModel;
}

@ObjectType("LotteryInventoryBookPayload")
export class LotteryInventoryBookPayload {
  @Field(() => LotteryInventoryBookDetailModel)
  item!: LotteryInventoryBookDetailModel;
}

/** 查刮刮樂的一個結果(同一個本號對到多款遊戲時有多筆)。 */
@ObjectType("LotteryTicketLookupItem")
export class LotteryTicketLookupItemModel {
  @Field(() => ID)
  bookId!: string;

  @Field(() => String)
  bookNo!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  @Field(() => Int)
  unitPrice!: number;

  @Field(() => ID)
  ticketId!: string;

  @Field(() => String)
  ticketNo!: string;

  @Field(() => String)
  status!: string;

  @Field(() => Int)
  version!: number;

  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  responsibleOrg!: LotteryInventoryRefModel | null;
}

@ObjectType("LotteryTicketLookupPayload")
export class LotteryTicketLookupPayload {
  @Field(() => [LotteryTicketLookupItemModel])
  items!: LotteryTicketLookupItemModel[];
}

/** 待查·遺失分頁的一列:一本 × 一種狀態(待查 / 遺失)。 */
@ObjectType("LotteryInvestigationRow")
export class LotteryInvestigationRowModel {
  @Field(() => ID)
  bookId!: string;

  @Field(() => String)
  bookNo!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  @Field(() => Int)
  unitPrice!: number;

  /** `investigating` / `lost`。 */
  @Field(() => String)
  status!: string;

  @Field(() => LotteryInventoryRefModel, { nullable: true })
  responsibleOrg!: LotteryInventoryRefModel | null;

  /** 最近一筆待查 / 遺失事件的單據。 */
  @Field(() => String, { nullable: true })
  refType!: string | null;

  @Field(() => String, { nullable: true })
  refSerialNo!: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  at!: Date | null;

  /** 登記到今天幾天(租戶時區的日曆天差,同經銷商的「距今天數」);沒有日期 → null。 */
  @Field(() => Int, { nullable: true })
  days!: number | null;

  /** 這幾張的單張成本加總(四捨五入到元);沒有 `inventory.show-cost` → null。 */
  @Field(() => Int, { nullable: true })
  cost!: number | null;

  /** 張數(未拆整本:待標註的跳號實體不存在,不算) */
  @Field(() => Int)
  ticketCount!: number;

  @Field(() => [LotteryInventoryTicketModel])
  tickets!: LotteryInventoryTicketModel[];

  /**
   * 系統預設帶入的張號(待查·遺失·未對號;張數店規格 7.9、13.2):依「遊戲 × 責任分店 × 來源盤點」一列,
   * 不給 [尋回](找到實體請刷條碼尋回,或做全店重刷)。確定的待查 / 遺失 = false(一本 × 一種狀態一列)
   */
  /**
   * 本的來源(`purchase` / `opening`;期初建檔規格 5.3):期初建檔的本在「本」那格加「期初建檔」標籤,
   * 「來源」「天數」仍是讓這幾張變待查 / 遺失的單據與天數。未對號的列不照本分 → null
   */
  @Field(() => String, { nullable: true })
  bookSource!: string | null;

  @Field(() => Boolean)
  unmatched!: boolean;

  /** 未對號的列:來源盤點的類型(`shift` / `daily` / `adhoc`,畫面「11/01 交班盤點」);其他 = null */
  @Field(() => String, { nullable: true })
  sourceStocktakeType!: string | null;

  /** 未對號的列:依本列出張號(確定的列 = 空;本號與張號看 `bookNo`、`tickets`) */
  @Field(() => [LotteryInvestigationBookTicketsModel])
  unmatchedBooks!: LotteryInvestigationBookTicketsModel[];
}

/** 待查·遺失·未對號一列裡的一本與張號(展開看本與張號,標「系統預設帶入」)。 */
@ObjectType("LotteryInvestigationBookTickets")
export class LotteryInvestigationBookTicketsModel {
  @Field(() => ID)
  bookId!: string;

  @Field(() => String)
  bookNo!: string;

  @Field(() => [String])
  ticketNos!: string[];
}

@ObjectType("LotteryInvestigationsPayload")
export class LotteryInvestigationsPayload {
  @Field(() => [LotteryInvestigationRowModel])
  items!: LotteryInvestigationRowModel[];

  @Field(() => Boolean)
  canRecover!: boolean;
}

/** 遊戲(矩陣的欄、庫存概況的列)。 */
@ObjectType("LotteryInventoryGame")
export class LotteryInventoryGameModel {
  @Field(() => ID)
  id!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  name!: string;
}

/** 預計要給本數的一格(分店 × 遊戲):已給 = 整本 N 本 + 零碎 N 張。 */
@ObjectType("LotteryAllocationCell")
export class LotteryAllocationCellModel {
  @Field(() => ID)
  orgId!: string;

  @Field(() => ID)
  gameId!: string;

  /** 沒有設定 → null。 */
  @Field(() => Int, { nullable: true })
  plannedBooks!: number | null;

  @Field(() => String, { nullable: true })
  note!: string | null;

  @Field(() => Int)
  givenBooks!: number;

  @Field(() => Int)
  givenExtraTickets!: number;
}

/** 預計要給本數(規格 7.6):庫存管理的矩陣、遊戲詳情、乙類詳情共用。 */
@ObjectType("LotteryAllocationsPayload")
export class LotteryAllocationsPayload {
  @Field(() => [LotteryInventoryRefModel])
  stores!: LotteryInventoryRefModel[];

  @Field(() => [LotteryInventoryGameModel])
  games!: LotteryInventoryGameModel[];

  @Field(() => [LotteryAllocationCellModel])
  cells!: LotteryAllocationCellModel[];

  /** `inventory.edit-allocations`;false = 唯讀。 */
  @Field(() => Boolean)
  canEdit!: boolean;
}

@ObjectType("LotteryAllocationPayload")
export class LotteryAllocationPayload {
  @Field(() => LotteryAllocationCellModel)
  item!: LotteryAllocationCellModel;
}

/** 庫存概況的一列(分店 × 遊戲):未拆(本)、檯面(張)、已售(張)。 */
@ObjectType("LotteryStockOverviewRow")
export class LotteryStockOverviewRowModel {
  @Field(() => LotteryInventoryRefModel)
  org!: LotteryInventoryRefModel;

  @Field(() => LotteryInventoryGameModel)
  game!: LotteryInventoryGameModel;

  @Field(() => Int)
  unopenedBooks!: number;

  /** 庫存(拆過):拆過的本在庫存的未售張數(收回、尋回、調回)。 */
  @Field(() => Int)
  openedStockTickets!: number;

  @Field(() => Int)
  counterTickets!: number;

  @Field(() => Int)
  soldTickets!: number;
}

@ObjectType("LotteryStockOverviewPayload")
export class LotteryStockOverviewPayload {
  @Field(() => [LotteryStockOverviewRowModel])
  items!: LotteryStockOverviewRowModel[];
}

/** 更正跳號 / 尋回 / 報廢的結果。 */
@ObjectType("LotteryInventoryActionPayload")
export class LotteryInventoryActionPayload {
  /** 處理的張數。 */
  @Field(() => Int)
  count!: number;

  /** 報廢的損失(批購成本,四捨五入到元);沒有 `inventory.show-cost` 或不是報廢 → null。 */
  @Field(() => Int, { nullable: true })
  lossCost!: number | null;
}

/** 操作者看得到的店(尋回「回到哪家店」的選項)。 */
@ObjectType("LotteryInventoryStoresPayload")
export class LotteryInventoryStoresPayload {
  @Field(() => [LotteryInventoryRefModel])
  items!: LotteryInventoryRefModel[];
}

/** 依遊戲統計的一列(一款遊戲;只算範圍內還有剩餘的本)。 */
@ObjectType("LotteryInventoryGameStatsRow")
export class LotteryInventoryGameStatsRowModel {
  @Field(() => ID)
  gameId!: string;

  @Field(() => String)
  gameCode!: string;

  @Field(() => String)
  gameName!: string;

  @Field(() => Int)
  unitPrice!: number;

  /** 幾本(範圍內還有剩餘的)。 */
  @Field(() => Int)
  bookCount!: number;

  /** 剩餘:範圍內的未售張(庫存 + 檯面 + 在途),扣待標註。 */
  @Field(() => Int)
  remaining!: number;

  /** 總張數:這些本的整本總張數(同庫存列表;D4)。 */
  @Field(() => Int)
  total!: number;

  /** 庫存金額(面額)= 剩餘 × 單張金額。 */
  @Field(() => Int)
  faceAmount!: number;

  /** 批購成本 = 剩餘張的單張成本加總,四捨五入到元;沒有 `inventory.show-cost` = null。 */
  @Field(() => Int, { nullable: true })
  cost!: number | null;
}

/** 依遊戲統計(庫存分頁 [依遊戲統計];依遊戲代號排序,上方合計)。 */
@ObjectType("LotteryInventoryGameStatsPayload")
export class LotteryInventoryGameStatsPayload {
  /** 統計的分店名稱(對話框標題「依遊戲統計 · 中山店」);看得到的全部分店 = null。 */
  @Field(() => String, { nullable: true })
  orgName!: string | null;

  @Field(() => [LotteryInventoryGameStatsRowModel])
  items!: LotteryInventoryGameStatsRowModel[];

  @Field(() => Int)
  remaining!: number;

  @Field(() => Int)
  total!: number;

  @Field(() => Int)
  faceAmount!: number;

  /** 沒有 `inventory.show-cost` = null。 */
  @Field(() => Int, { nullable: true })
  cost!: number | null;
}
