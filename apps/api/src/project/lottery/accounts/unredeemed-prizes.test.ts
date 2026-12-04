import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Types } from "mongoose";

import { ticketKeyOf } from "@repo/domain/project/lottery";
import { ACCOUNTS_PERMISSIONS as P } from "@repo/domain/project/lottery-accounts";

import {
  type AuthTestApp,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg } from "../../../auth/test-support/fixtures";
import { OrgsRepository } from "../../../database/database.module";
import { tenantBoundaryContext } from "../../../database/tenant-boundary-context";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import { INVENTORY_MODULE_KEY } from "../../database/lottery-inventory/inventory-module-key";
import { errorOf, ok } from "../test-support/master-data-fixtures";
import { insertPeriodClose } from "../test-support/period-close-fixtures";
import {
  createAccountsOperator,
  seedAccountsAuthorization,
} from "./test-support/accounts-fixtures";
import { UnredeemedPrizeBalances } from "./unredeemed-prize-balances";

const PRIZE_FIELDS = /* GraphQL */ `
  fragment TestPrizeFields on LotteryUnredeemedPrize {
    id
    org {
      id
      name
    }
    prizeAmount
    incomeTax
    stampTax
    payoutAmount
    systemIncomeTax
    systemStampTax
    systemPayoutAmount
    ticketLabel
    isOwnStore
    debitAccount {
      id
      label
    }
    debitAmount
    debitTransactionId
    status
    claimAmount
    claimTransactionId
    abilities {
      canClaim
      canReverse
    }
  }
`;

const LIST = /* GraphQL */ `
  ${PRIZE_FIELDS}
  query TestPrizes($input: LotteryUnredeemedPrizesInput!) {
    lotteryUnredeemedPrizes(input: $input) {
      items {
        ...TestPrizeFields
      }
      totalCount
      unclaimedCount
      unclaimedPayout
    }
  }
`;

const RECORD = /* GraphQL */ `
  ${PRIZE_FIELDS}
  mutation TestRecordPrize($input: RecordLotteryUnredeemedPrizeInput!) {
    recordLotteryUnredeemedPrize(input: $input) {
      ...TestPrizeFields
    }
  }
`;

const CLAIM = /* GraphQL */ `
  ${PRIZE_FIELDS}
  mutation TestClaimPrize($input: ClaimLotteryUnredeemedPrizeInput!) {
    claimLotteryUnredeemedPrize(input: $input) {
      ...TestPrizeFields
    }
  }
`;

const REVERSE = /* GraphQL */ `
  ${PRIZE_FIELDS}
  mutation TestReversePrize($input: ReverseLotteryUnredeemedPrizeInput!) {
    reverseLotteryUnredeemedPrize(input: $input) {
      ...TestPrizeFields
    }
  }
`;

const CREATE_ACCOUNT = /* GraphQL */ `
  mutation TestCreateAccount($input: CreateLotteryBankAccountInput!) {
    createLotteryBankAccount(input: $input) {
      item {
        id
      }
    }
  }
`;

const TRANSACTIONS = /* GraphQL */ `
  query TestTransactions($input: LotteryBankTransactionsInput!) {
    lotteryBankTransactions(input: $input) {
      items {
        id
        type
        direction
        amount
        refType
        refId
        summary
        reversalOf
      }
    }
  }
`;

const RECORD_TX = /* GraphQL */ `
  mutation TestRecordTx($input: RecordLotteryBankTransactionInput!) {
    recordLotteryBankTransaction(input: $input) {
      item {
        id
      }
    }
  }
`;

const REVERSE_TX = /* GraphQL */ `
  mutation TestReverseTx($input: ReverseLotteryBankTransactionInput!) {
    reverseLotteryBankTransaction(input: $input) {
      item {
        id
      }
    }
  }
`;

interface PrizeRow {
  id: string;
  org: { id: string; name: string };
  prizeAmount: number;
  incomeTax: number;
  stampTax: number;
  payoutAmount: number;
  systemIncomeTax: number;
  systemStampTax: number;
  systemPayoutAmount: number;
  ticketLabel: string | null;
  isOwnStore: boolean | null;
  debitAccount: { id: string; label: string } | null;
  debitAmount: number | null;
  debitTransactionId: string | null;
  status: string;
  claimAmount: number | null;
  claimTransactionId: string | null;
  abilities: { canClaim: boolean; canReverse: boolean };
}

interface TransactionRow {
  id: string;
  type: string;
  direction: string;
  amount: number;
  refType: string | null;
  refId: string | null;
  summary: string | null;
  reversalOf: string | null;
}

const PHOTO =
  "unredeemed-prize-photos/0f8fad5b-d9cb-469f-a165-70867728950e.jpg";
const DAY = "2026-11-20T00:00:00.000+08:00";
const back = (ticketNo: string) => `5164-1-056527-${ticketNo}-0-6`;

/**
 * 銀未兌(客戶回饋 2026-12 B5–B9、M-3):打真的 GraphQL 端點、對真 MongoDB(TEST-07)。
 * 稅額預設、扣款與領獎的銀行交易、沖正任一筆同步狀態、票號鎖、權限與可見範圍、期末未領。
 */
describe("銀未兌(GraphQL 端點 + 真 MongoDB)", () => {
  let api: AuthTestApp;
  let tenant: Types.ObjectId;
  let storeA: Types.ObjectId;
  let storeB: Types.ObjectId;
  let hq: string;
  let managerA: string;
  let viewerA: string;
  let accountId: string;

  const record = (input: Record<string, unknown>, token = hq) =>
    ok<{ recordLotteryUnredeemedPrize: PrizeRow }>(api, token, RECORD, {
      input: {
        orgId: String(storeA),
        occurredAt: DAY,
        photoPath: PHOTO,
        prizeAmount: 10_000,
        ...input,
      },
    }).then((data) => data.recordLotteryUnredeemedPrize);

  const transactions = () =>
    ok<{ lotteryBankTransactions: { items: TransactionRow[] } }>(
      api,
      hq,
      TRANSACTIONS,
      { input: { accountId } },
    ).then((data) => data.lotteryBankTransactions.items);

  beforeAll(async () => {
    api = await startAuthTestApp("scratch-lot-test-unredeemed-prizes");
    await seedAccountsAuthorization(api.connection);
    tenant = await createOrg(api.connection, {
      name: "租戶銀",
      settings: { visibility: "subtree" },
    });
    storeA = await createOrg(api.connection, {
      name: "中山店",
      parentId: tenant,
    });
    storeB = await createOrg(api.connection, {
      name: "新竹店",
      parentId: tenant,
    });
    ({ token: hq } = await createAccountsOperator(api, api.connection, {
      orgId: tenant,
      permissionKeys: Object.values(P),
    }));
    ({ token: managerA } = await createAccountsOperator(api, api.connection, {
      orgId: storeA,
      ownerOrgId: tenant,
      permissionKeys: [
        P.viewBankAccounts,
        P.viewUnredeemedPrizes,
        P.recordUnredeemedPrize,
        P.reverseUnredeemedPrize,
      ],
    }));
    ({ token: viewerA } = await createAccountsOperator(api, api.connection, {
      orgId: storeA,
      ownerOrgId: tenant,
      permissionKeys: [P.viewUnredeemedPrizes],
    }));
    const created = await ok<{
      createLotteryBankAccount: { item: { id: string } };
    }>(api, hq, CREATE_ACCOUNT, {
      input: {
        bankCode: "004",
        accountNo: "1234567890",
        accountName: "好運彩券行",
        openingBalance: 100_000,
        openingDate: "2026-10-01T00:00:00.000Z",
        shareOrgs: [{ orgId: String(tenant), includeDescendants: true }],
      },
    });
    accountId = created.createLotteryBankAccount.item.id;
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  it("登記:稅額缺席 = 系統算的(各自四捨五入到元);改過的另存系統值;照片要是銀未兌照片;沒選扣款不記帳", async () => {
    const plain = await record({ prizeAmount: 12_345 });
    expect(plain).toMatchObject({
      org: { name: "中山店" },
      incomeTax: 2469,
      stampTax: 49,
      payoutAmount: 9827,
      systemIncomeTax: 2469,
      systemStampTax: 49,
      systemPayoutAmount: 9827,
      ticketLabel: null,
      debitAccount: null,
      debitTransactionId: null,
      status: "unclaimed",
      abilities: { canClaim: true, canReverse: true },
    });
    const edited = await record({
      prizeAmount: 10_000,
      incomeTax: 1900,
      payoutAmount: 8000,
    });
    expect(edited).toMatchObject({
      incomeTax: 1900,
      stampTax: 40,
      payoutAmount: 8000,
      systemIncomeTax: 2000,
      systemStampTax: 40,
      systemPayoutAmount: 7960,
    });
    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: "punch-photos/0f8fad5b-d9cb-469f-a165-70867728950e.jpg",
          prizeAmount: 10_000,
        },
      }),
    ).toMatchObject({
      code: "VALIDATION_FAILED",
      reason: "UNREDEEMED_PRIZE_PHOTO_INVALID",
    });
    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
          payoutAmount: 10_001,
          stampTax: -1,
        },
      }),
    ).toMatchObject({
      code: "VALIDATION_FAILED",
      fields: ["stampTax", "payoutAmount"],
    });
  });

  it("日期 / 領獎日期不能是已關帳的月份(M-3)", async () => {
    const reopen = await insertPeriodClose(api.connection, {
      tenantId: tenant,
      month: "2026-10",
      periodStart: new Date("2026-10-01T00:00:00+08:00"),
      periodEnd: new Date("2026-11-01T00:00:00+08:00"),
    });
    try {
      expect(
        await errorOf(api, hq, RECORD, {
          input: {
            orgId: String(storeA),
            occurredAt: "2026-10-31T00:00:00.000+08:00",
            photoPath: PHOTO,
            prizeAmount: 10_000,
          },
        }),
      ).toMatchObject({ reason: "PERIOD_CLOSED", fields: ["occurredAt"] });
      const row = await record({});
      expect(
        await errorOf(api, hq, CLAIM, {
          input: {
            id: row.id,
            accountId,
            amount: 7960,
            claimedAt: "2026-10-15T00:00:00.000+08:00",
          },
        }),
      ).toMatchObject({ reason: "PERIOD_CLOSED", fields: ["claimedAt"] });
    } finally {
      await reopen();
    }
  });

  it("扣款 + 領獎 + 沖正:扣款記「銀未兌」、領獎記「兌獎入帳」;已領獎不能沖正;沖正入帳回到未領獎;沖正扣款帶動銀未兌", async () => {
    const row = await record({ debitAccountId: accountId });
    expect(row.debitAccount?.label).toContain("好運彩券行");
    let rows = await transactions();
    const debit = rows.find((tx) => tx.id === row.debitTransactionId);
    expect(debit).toMatchObject({
      type: "unredeemed_prize",
      direction: "out",
      amount: 7960,
      refType: "unredeemed-prize",
      refId: row.id,
      summary: "銀未兌",
    });

    const claimed = await ok<{ claimLotteryUnredeemedPrize: PrizeRow }>(
      api,
      hq,
      CLAIM,
      {
        input: { id: row.id, accountId, amount: 7960, claimedAt: DAY },
      },
    ).then((data) => data.claimLotteryUnredeemedPrize);
    expect(claimed).toMatchObject({
      status: "claimed",
      claimAmount: 7960,
      abilities: { canClaim: false, canReverse: false },
    });
    rows = await transactions();
    expect(
      rows.find((tx) => tx.id === claimed.claimTransactionId),
    ).toMatchObject({
      type: "redemption_income",
      direction: "in",
      amount: 7960,
      refType: "unredeemed-prize",
      refId: row.id,
    });
    // 已領獎:銀未兌的 [沖正]、銀行沖正扣款都擋下(要先沖正入帳)
    expect(
      await errorOf(api, hq, REVERSE, {
        input: { id: row.id, reason: "打錯" },
      }),
    ).toMatchObject({ reason: "UNREDEEMED_PRIZE_CLAIMED" });
    expect(
      await errorOf(api, hq, REVERSE_TX, {
        input: { id: row.debitTransactionId, reason: "打錯" },
      }),
    ).toMatchObject({ reason: "UNREDEEMED_PRIZE_CLAIMED" });
    // 重複領獎擋下
    expect(
      await errorOf(api, hq, CLAIM, {
        input: { id: row.id, accountId, amount: 7960, claimedAt: DAY },
      }),
    ).toMatchObject({ reason: "UNREDEEMED_PRIZE_CLAIMED" });

    // 銀行帳戶沖正那筆入帳 → 回到未領獎
    await ok(api, hq, REVERSE_TX, {
      input: { id: claimed.claimTransactionId, reason: "入錯帳戶" },
    });
    const back1 = await ok<{
      lotteryUnredeemedPrizes: { items: PrizeRow[] };
    }>(api, hq, LIST, { input: { orgId: String(storeA) } });
    expect(
      back1.lotteryUnredeemedPrizes.items.find((item) => item.id === row.id),
    ).toMatchObject({
      status: "unclaimed",
      claimTransactionId: null,
      abilities: { canClaim: true, canReverse: true },
    });

    // 銀行帳戶沖正扣款 → 銀未兌一起沖正
    await ok(api, hq, REVERSE_TX, {
      input: { id: row.debitTransactionId, reason: "現金另外運來" },
    });
    const after = await ok<{
      lotteryUnredeemedPrizes: { items: PrizeRow[] };
    }>(api, hq, LIST, { input: { status: "reversed" } });
    expect(after.lotteryUnredeemedPrizes.items.map((item) => item.id)).toEqual(
      expect.arrayContaining([row.id]),
    );

    // 銀未兌的 [沖正]:扣款那筆一起反向
    const second = await record({ debitAccountId: accountId });
    const reversed = await ok<{ reverseLotteryUnredeemedPrize: PrizeRow }>(
      api,
      hq,
      REVERSE,
      { input: { id: second.id, reason: "重複登記" } },
    ).then((data) => data.reverseLotteryUnredeemedPrize);
    expect(reversed.status).toBe("reversed");
    rows = await transactions();
    expect(
      rows.filter((tx) => tx.reversalOf === second.debitTransactionId),
    ).toHaveLength(1);
    expect(
      await errorOf(api, hq, REVERSE, {
        input: { id: second.id, reason: "再一次" },
      }),
    ).toMatchObject({ reason: "UNREDEEMED_PRIZE_NOT_UNCLAIMED" });
  });

  it("扣款金額:預設 = 給客戶金額、可改小(銀行只記扣款金額,沖正反向實際扣款);超過或沒選帳戶卻給了 → 欄位錯誤", async () => {
    const full = await record({ debitAccountId: accountId });
    expect(full).toMatchObject({ payoutAmount: 7960, debitAmount: 7960 });
    const partial = await record({
      debitAccountId: accountId,
      debitAmount: 5000,
    });
    expect(partial).toMatchObject({ payoutAmount: 7960, debitAmount: 5000 });
    let rows = await transactions();
    expect(
      rows.find((tx) => tx.id === partial.debitTransactionId),
    ).toMatchObject({
      type: "unredeemed_prize",
      direction: "out",
      amount: 5000,
    });
    await ok(api, hq, REVERSE, {
      input: { id: partial.id, reason: "重複登記" },
    });
    rows = await transactions();
    expect(
      rows.find((tx) => tx.reversalOf === partial.debitTransactionId),
    ).toMatchObject({ direction: "in", amount: 5000 });

    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
          debitAccountId: accountId,
          debitAmount: 7961,
        },
      }),
    ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["debitAmount"] });
    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
          debitAmount: 100,
        },
      }),
    ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["debitAmount"] });
    // 沒選扣款帳戶 → 扣款金額 null
    expect(await record({})).toMatchObject({
      debitAccount: null,
      debitAmount: null,
    });
  });

  it("外店(AC-10):編號對到登記分店持有的張 = 本店;對不到 = 外店;沒填編號 = null", async () => {
    await api.connection.collection("lottery_tickets").insertOne({
      tenantId: tenant,
      moduleKey: INVENTORY_MODULE_KEY,
      orgId: storeA,
      // 背面編號 `5164-1-056527-201-0-6` 的本號是 7 碼 `0056527`
      bookNo: "0056527",
      ticketNo: "201",
      ticketKey: ticketKeyOf("5164", "0056527", "201"),
      deletedAt: null,
    });
    expect(await record({ ticketCode: back("201") })).toMatchObject({
      ticketLabel: "5164-056527-201",
      isOwnStore: true,
    });
    expect(await record({ ticketCode: back("202") })).toMatchObject({
      ticketLabel: "5164-056527-202",
      isOwnStore: false,
    });
    expect(await record({})).toMatchObject({ isOwnStore: null });
  });

  it("票號鎖(B7):同一張不能登記兩次(別家店也算);沖正後釋放、可以再登記;[登記交易] 不能選「銀未兌」", async () => {
    const first = await record({ ticketCode: back("101") });
    expect(first.ticketLabel).toBe("5164-056527-101");
    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeB),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
          ticketCode: back("101"),
        },
      }),
    ).toMatchObject({
      reason: "TICKET_ALREADY_REDEEMED",
      fields: ["ticketCode"],
    });
    expect(
      await errorOf(api, hq, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
          ticketCode: "abc",
        },
      }),
    ).toMatchObject({ reason: "TICKET_CODE_INVALID" });
    // 同時登記同一張:只有一個成功
    const results = await Promise.all(
      [storeA, storeB].map((orgId) =>
        api.graphql(
          RECORD,
          {
            input: {
              orgId: String(orgId),
              occurredAt: DAY,
              photoPath: PHOTO,
              prizeAmount: 10_000,
              ticketCode: back("102"),
            },
          },
          { accessToken: hq },
        ),
      ),
    );
    expect(
      results.filter((result) => result.errors === undefined),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.errors !== undefined)?.errors?.[0]
        ?.extensions,
    ).toMatchObject({ reason: "TICKET_ALREADY_REDEEMED" });

    await ok(api, hq, REVERSE, { input: { id: first.id, reason: "登記錯" } });
    const again = await record({ ticketCode: back("101") });
    expect(again.status).toBe("unclaimed");

    expect(
      await errorOf(api, hq, RECORD_TX, {
        input: {
          accountId,
          type: "unredeemed_prize",
          amount: 100,
          occurredAt: DAY,
        },
      }),
    ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["type"] });
  });

  it("權限與可見範圍:店長看自己的店、可以登記 / 沖正;只能看的沒有按鈕、不能登記;別家店的分店 → 擋下", async () => {
    await record({}, managerA);
    const list = await ok<{
      lotteryUnredeemedPrizes: { items: PrizeRow[] };
    }>(api, managerA, LIST, { input: {} });
    expect(
      new Set(list.lotteryUnredeemedPrizes.items.map((item) => item.org.name)),
    ).toEqual(new Set(["中山店"]));
    expect(
      await errorOf(api, managerA, RECORD, {
        input: {
          orgId: String(storeB),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
        },
      }),
    ).toMatchObject({ code: "VALIDATION_FAILED", fields: ["orgId"] });
    const viewed = await ok<{
      lotteryUnredeemedPrizes: { items: PrizeRow[] };
    }>(api, viewerA, LIST, { input: { status: "unclaimed" } });
    expect(
      viewed.lotteryUnredeemedPrizes.items.every(
        (item) => !item.abilities.canClaim && !item.abilities.canReverse,
      ),
    ).toBe(true);
    expect(
      await errorOf(api, viewerA, RECORD, {
        input: {
          orgId: String(storeA),
          occurredAt: DAY,
          photoPath: PHOTO,
          prizeAmount: 10_000,
        },
      }),
    ).toMatchObject({ code: "FORBIDDEN" });
  });

  it("某個時點還沒領獎的(營運報表 / 關帳快照):由時間重算,不看目前狀態", async () => {
    const orgs = api.app.get(OrgsRepository);
    const reader = await tenantBoundaryContext(orgs, null, tenant);
    const balances = api.app.get(UnredeemedPrizeBalances);
    const dec = await record({
      orgId: String(storeB),
      occurredAt: "2026-12-02T00:00:00.000+08:00",
      prizeAmount: 6000,
    });
    // 12/01 前還沒登記
    const before = await balances.unclaimedAt(
      reader,
      new Date("2026-12-01T00:00:00+08:00"),
      [storeB],
    );
    expect(before.get(String(storeB))).toBeUndefined();
    await ok(api, hq, CLAIM, {
      input: {
        id: dec.id,
        accountId,
        amount: dec.payoutAmount,
        claimedAt: "2026-12-03T00:00:00.000+08:00",
      },
    });
    const between = await balances.unclaimedAt(
      reader,
      new Date("2026-12-03T00:00:00+08:00"),
      [storeB],
    );
    expect(between.get(String(storeB))).toEqual({
      count: 1,
      amount: dec.payoutAmount,
    });
    const period = await balances.periodOf(
      reader,
      storeB,
      new Date("2026-12-01T00:00:00+08:00"),
      new Date("2027-01-01T00:00:00+08:00"),
    );
    expect(period).toEqual({
      registered: { count: 1, amount: dec.payoutAmount },
      reversed: { count: 0, amount: 0 },
      claimed: { count: 1, amount: dec.payoutAmount },
      unclaimedAtEnd: { count: 0, amount: 0 },
    });
  });
});
