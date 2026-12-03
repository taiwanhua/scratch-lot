import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { HydratedDocument } from "mongoose";

import {
  BaseRepository,
  type RepositoryModel,
} from "../../../database/base.repository";
import { LotteryDealerContact } from "./lottery-dealer-contact.schema";
import { LotteryDealerSignin } from "./lottery-dealer-signin.schema";
import { LotteryDealer } from "./lottery-dealer.schema";
import { LotteryFarmAssociationLock } from "./lottery-farm-association-lock.schema";
import { LotteryFarmAssociation } from "./lottery-farm-association.schema";
import { LotteryRelationship } from "./lottery-relationship.schema";
import { LotteryWholesaleCustomerLock } from "./lottery-wholesale-customer-lock.schema";
import { LotteryWholesaleCustomer } from "./lottery-wholesale-customer.schema";

export type LotteryDealerDocument = HydratedDocument<LotteryDealer>;
export type LotteryDealerContactDocument =
  HydratedDocument<LotteryDealerContact>;
export type LotteryDealerSigninDocument = HydratedDocument<LotteryDealerSignin>;
export type LotteryRelationshipDocument = HydratedDocument<LotteryRelationship>;
export type LotteryFarmAssociationDocument =
  HydratedDocument<LotteryFarmAssociation>;
export type LotteryFarmAssociationLockDocument =
  HydratedDocument<LotteryFarmAssociationLock>;
export type LotteryWholesaleCustomerLockDocument =
  HydratedDocument<LotteryWholesaleCustomerLock>;
export type LotteryWholesaleCustomerDocument =
  HydratedDocument<LotteryWholesaleCustomer>;

/** lottery_dealers(經銷商)。 */
@Injectable()
export class LotteryDealersRepository extends BaseRepository<
  LotteryDealer,
  LotteryDealerDocument
> {
  constructor(
    @InjectModel(LotteryDealer.name)
    model: RepositoryModel<LotteryDealer, LotteryDealerDocument>,
  ) {
    super(model);
  }
}

/** lottery_dealer_contacts(關係人)。 */
@Injectable()
export class LotteryDealerContactsRepository extends BaseRepository<
  LotteryDealerContact,
  LotteryDealerContactDocument
> {
  constructor(
    @InjectModel(LotteryDealerContact.name)
    model: RepositoryModel<LotteryDealerContact, LotteryDealerContactDocument>,
  ) {
    super(model);
  }
}

/** lottery_dealer_signins(見簽)。 */
@Injectable()
export class LotteryDealerSigninsRepository extends BaseRepository<
  LotteryDealerSignin,
  LotteryDealerSigninDocument
> {
  constructor(
    @InjectModel(LotteryDealerSignin.name)
    model: RepositoryModel<LotteryDealerSignin, LotteryDealerSigninDocument>,
  ) {
    super(model);
  }
}

/** lottery_relationships(刮刮樂的關聯)。 */
@Injectable()
export class LotteryRelationshipsRepository extends BaseRepository<
  LotteryRelationship,
  LotteryRelationshipDocument
> {
  constructor(
    @InjectModel(LotteryRelationship.name)
    model: RepositoryModel<LotteryRelationship, LotteryRelationshipDocument>,
  ) {
    super(model);
  }
}

/** lottery_wholesale_customers(批售客戶)。 */
@Injectable()
export class LotteryWholesaleCustomersRepository extends BaseRepository<
  LotteryWholesaleCustomer,
  LotteryWholesaleCustomerDocument
> {
  constructor(
    @InjectModel(LotteryWholesaleCustomer.name)
    model: RepositoryModel<
      LotteryWholesaleCustomer,
      LotteryWholesaleCustomerDocument
    >,
  ) {
    super(model);
  }
}

/** lottery_wholesale_customer_locks(批售客戶的守門文件)。 */
@Injectable()
export class LotteryWholesaleCustomerLocksRepository extends BaseRepository<
  LotteryWholesaleCustomerLock,
  LotteryWholesaleCustomerLockDocument
> {
  constructor(
    @InjectModel(LotteryWholesaleCustomerLock.name)
    model: RepositoryModel<
      LotteryWholesaleCustomerLock,
      LotteryWholesaleCustomerLockDocument
    >,
  ) {
    super(model);
  }
}

/** lottery_farm_associations(農會)。 */
@Injectable()
export class LotteryFarmAssociationsRepository extends BaseRepository<
  LotteryFarmAssociation,
  LotteryFarmAssociationDocument
> {
  constructor(
    @InjectModel(LotteryFarmAssociation.name)
    model: RepositoryModel<
      LotteryFarmAssociation,
      LotteryFarmAssociationDocument
    >,
  ) {
    super(model);
  }
}

/** lottery_farm_association_locks(農會的守門文件)。 */
@Injectable()
export class LotteryFarmAssociationLocksRepository extends BaseRepository<
  LotteryFarmAssociationLock,
  LotteryFarmAssociationLockDocument
> {
  constructor(
    @InjectModel(LotteryFarmAssociationLock.name)
    model: RepositoryModel<
      LotteryFarmAssociationLock,
      LotteryFarmAssociationLockDocument
    >,
  ) {
    super(model);
  }
}
