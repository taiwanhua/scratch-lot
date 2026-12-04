import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import type { Types } from "mongoose";

import {
  type AuthTestApp,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg } from "../../../auth/test-support/fixtures";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import {
  ALL_MODULES,
  CREATE_CONTACT,
  CREATE_DEALER,
  DEALERS,
  type DealerRow,
  P,
  UPDATE_CONTACT,
  UPDATE_DEALER,
  contactInput,
  dealerInput,
  dealersToken,
  errorOf,
  ok,
  seedDealersAuthorization,
} from "./test-support/dealers-fixtures";

/** 個資欄位的讀取(經銷商的基本資訊另外讀,共用夾具的 fragment 只有身分證字號與戶籍地址)。 */
const DEALER_PERSONAL = /* GraphQL */ `
  query TestLotteryDealerPersonal($id: ID!) {
    lotteryDealer(id: $id) {
      item {
        id
        name
        licenseNo
        nationalId
        birthday
        phone
        mobile
        email
        mailingAddress
        residentialAddress
        residentialSameAsMailing
        note
      }
    }
  }
`;

const CONTACT_FIELDS = /* GraphQL */ `
  fragment TestContactPersonal on LotteryDealerContact {
    id
    name
    roles
    status
    note
    nationalId
    birthday
    phone
    mobile
    email
    mailingAddress
    residentialAddress
    residentialSameAsMailing
  }
`;

const CONTACT = /* GraphQL */ `
  ${CONTACT_FIELDS}
  query TestLotteryDealerContactPersonal($id: ID!) {
    lotteryDealerContact(id: $id) {
      item {
        ...TestContactPersonal
      }
    }
  }
`;

const CONTACTS = /* GraphQL */ `
  ${CONTACT_FIELDS}
  query TestLotteryDealerContactsPersonal($input: LotteryDealerContactsInput!) {
    lotteryDealerContacts(input: $input) {
      items {
        ...TestContactPersonal
      }
    }
  }
`;

type PersonalRow = Record<string, unknown> & { id: string };

interface AuditRow {
  targetId: unknown;
  action: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

const PERSONAL = {
  birthday: "1980-05-11T16:00:00.000Z",
  phone: "0225112233",
  mobile: "0912345678",
  email: "lee@example.com",
  mailingAddress: "台北市中山區南京東路 1 段 10 號",
  residentialSameAsMailing: true,
};

/**
 * 經銷商的「基本資訊」(`dealers.show-personal-info`)與關係人的「聯絡資訊」(`dealers.contacts.show-contact-info`):
 * 欄位級權限的四件事 —— 投影(api 不回)、關鍵字不比對、寫入守門(FIELD_FORBIDDEN;沒有就不能新增)、稽核 `[redacted]`。
 */
describe("經銷商與關係人的個資權限(2026-12 客戶回饋)", () => {
  let api: AuthTestApp;
  let tenantId: Types.ObjectId;
  /** 總部:全部權限(`dealers.*` 涵蓋兩項個資權限)。 */
  let hq: string;
  /** 店長型:新增 / 編輯都有,但沒有兩項個資權限。 */
  let noPersonal: string;
  /** 只綁模組。 */
  let viewer: string;

  beforeAll(async () => {
    api = await startAuthTestApp("lottery_dealer_personal_info_test");
    await seedDealersAuthorization(api.connection);
    tenantId = await createOrg(api.connection, { name: "好運彩券行" });
    hq = await dealersToken(api, api.connection, {
      orgId: tenantId,
      moduleKeys: ALL_MODULES,
      permissionKeys: [P.all, P.contactsAll],
    });
    noPersonal = await dealersToken(api, api.connection, {
      orgId: tenantId,
      moduleKeys: ALL_MODULES,
      permissionKeys: [P.create, P.edit, P.contactsCreate, P.contactsEdit],
    });
    viewer = await dealersToken(api, api.connection, {
      orgId: tenantId,
      moduleKeys: ALL_MODULES,
      permissionKeys: [],
    });
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  const createDealer = async (
    extra: Record<string, unknown> = {},
  ): Promise<DealerRow> => {
    const data = await ok<{ createLotteryDealer: { item: DealerRow } }>(
      api,
      hq,
      CREATE_DEALER,
      { input: dealerInput("A", { ...PERSONAL, note: "老客戶", ...extra }) },
    );
    return data.createLotteryDealer.item;
  };

  const createContact = async (
    extra: Record<string, unknown> = {},
  ): Promise<string> => {
    const data = await ok<{
      createLotteryDealerContact: { item: PersonalRow };
    }>(api, hq, CREATE_CONTACT, {
      input: contactInput(["TRUSTEE"], { ...PERSONAL, ...extra }),
    });
    return data.createLotteryDealerContact.item.id;
  };

  const dealerAs = async (token: string, id: string): Promise<PersonalRow> => {
    const data = await ok<{ lotteryDealer: { item: PersonalRow } }>(
      api,
      token,
      DEALER_PERSONAL,
      { id },
    );
    return data.lotteryDealer.item;
  };

  const contactAs = async (token: string, id: string): Promise<PersonalRow> => {
    const data = await ok<{ lotteryDealerContact: { item: PersonalRow } }>(
      api,
      token,
      CONTACT,
      { id },
    );
    return data.lotteryDealerContact.item;
  };

  const auditsOf = async (
    targetType: string,
    id: string,
  ): Promise<AuditRow[]> => {
    const logs = await api.connection
      .collection<AuditRow>("audit_logs")
      .find({ targetType })
      .toArray();
    return logs.filter((log) => String(log.targetId) === id);
  };

  /** 甲類列表以關鍵字查到的 id。 */
  const dealerIdsAs = async (
    token: string,
    keyword: string,
  ): Promise<string[]> => {
    const data = await ok<{ lotteryDealers: { items: DealerRow[] } }>(
      api,
      token,
      DEALERS,
      { input: { type: "A", keyword } },
    );
    return data.lotteryDealers.items.map((row) => row.id);
  };

  /** 關係人列表以關鍵字查到的 id。 */
  const contactIdsAs = async (
    token: string,
    keyword: string,
  ): Promise<string[]> => {
    const data = await ok<{
      lotteryDealerContacts: { items: PersonalRow[] };
    }>(api, token, CONTACTS, { input: { keyword } });
    return data.lotteryDealerContacts.items.map((item) => item.id);
  };

  describe("經銷商的基本資訊(dealers.show-personal-info)", () => {
    it("投影:沒有權限時列表與單筆都不回基本資訊;姓名、證號、備註照常", async () => {
      const a = await createDealer();
      expect(await dealerAs(hq, a.id)).toMatchObject({
        nationalId: a.nationalId,
        mobile: PERSONAL.mobile,
        email: PERSONAL.email,
        residentialSameAsMailing: true,
        residentialAddress: PERSONAL.mailingAddress,
      });
      for (const token of [noPersonal, viewer]) {
        expect(await dealerAs(token, a.id)).toEqual({
          id: a.id,
          name: a.name,
          licenseNo: a.licenseNo,
          nationalId: null,
          birthday: null,
          phone: null,
          mobile: null,
          email: null,
          mailingAddress: null,
          residentialAddress: null,
          residentialSameAsMailing: null,
          note: "老客戶",
        });
      }
      const list = await ok<{ lotteryDealers: { items: DealerRow[] } }>(
        api,
        viewer,
        DEALERS,
        { input: { type: "A", keyword: a.licenseNo } },
      );
      expect(list.lotteryDealers.items).toHaveLength(1);
      expect(list.lotteryDealers.items[0]).toMatchObject({
        nationalId: null,
        residentialAddress: null,
      });
    });

    it("關鍵字:沒有權限不比對身分證字號(證號、姓名照常)", async () => {
      const a = await createDealer({ name: "個資搜尋甲" });
      expect(await dealerIdsAs(hq, a.nationalId ?? "")).toEqual([a.id]);
      expect(await dealerIdsAs(viewer, a.nationalId ?? "")).toEqual([]);
      expect(await dealerIdsAs(viewer, "個資搜尋甲")).toEqual([a.id]);
      expect(await dealerIdsAs(viewer, a.licenseNo)).toEqual([a.id]);
    });

    it("寫入守門:沒有權限不能新增(身分證字號必填);編輯時送了任一基本資訊欄位(含 null)→ FIELD_FORBIDDEN", async () => {
      expect(
        await errorOf(api, noPersonal, CREATE_DEALER, {
          input: dealerInput("A"),
        }),
      ).toMatchObject({
        code: "FORBIDDEN",
        reason: "FIELD_FORBIDDEN",
        fields: ["nationalId"],
      });
      const a = await createDealer();
      expect(
        await errorOf(api, noPersonal, UPDATE_DEALER, {
          input: { id: a.id, mobile: null },
        }),
      ).toMatchObject({
        code: "FORBIDDEN",
        reason: "FIELD_FORBIDDEN",
        fields: ["mobile"],
      });
      expect(
        await errorOf(api, noPersonal, UPDATE_DEALER, {
          input: { id: a.id, residentialSameAsMailing: false },
        }),
      ).toMatchObject({ fields: ["residentialSameAsMailing"] });
      // 沒送個資欄位的編輯照常,而且不會清掉個資;備註不在個資範圍內
      const updated = await ok<{ updateLotteryDealer: { item: DealerRow } }>(
        api,
        noPersonal,
        UPDATE_DEALER,
        { input: { id: a.id, name: "改名", note: "改備註" } },
      );
      expect(updated.updateLotteryDealer.item).toMatchObject({
        name: "改名",
        nationalId: null,
      });
      expect(await dealerAs(hq, a.id)).toMatchObject({
        name: "改名",
        note: "改備註",
        nationalId: a.nationalId,
        mobile: PERSONAL.mobile,
      });
    });

    it("稽核:基本資訊一律 [redacted];姓名、備註照記", async () => {
      const a = await createDealer();
      await ok(api, hq, UPDATE_DEALER, {
        input: { id: a.id, mobile: "0987654321", note: "新備註" },
      });
      const logs = await auditsOf("lottery_dealer", a.id);
      expect(logs.map((log) => log.action)).toEqual([
        "lottery-dealer.create",
        "lottery-dealer.edit",
      ]);
      expect(logs[0]?.after).toMatchObject({
        name: a.name,
        nationalId: "[redacted]",
        birthday: "[redacted]",
        mobile: "[redacted]",
        email: "[redacted]",
        mailingAddress: "[redacted]",
        note: "老客戶",
      });
      expect(logs[1]).toMatchObject({
        before: { mobile: "[redacted]", note: "老客戶" },
        after: { mobile: "[redacted]", note: "新備註" },
      });
      const text = JSON.stringify(logs);
      for (const secret of [
        a.nationalId ?? "",
        PERSONAL.mobile,
        "0987654321",
        PERSONAL.email,
        PERSONAL.mailingAddress,
      ]) {
        expect(text).not.toContain(secret);
      }
    });
  });

  describe("關係人的聯絡資訊(dealers.contacts.show-contact-info)", () => {
    it("投影:沒有權限時單筆與列表都不回聯絡資訊(含身分證字號、生日);姓名、身分、備註照常", async () => {
      const id = await createContact({ note: "常來" });
      expect(await contactAs(hq, id)).toMatchObject({
        mobile: PERSONAL.mobile,
        birthday: PERSONAL.birthday,
      });
      expect(await contactAs(noPersonal, id)).toEqual({
        id,
        name: "關係人",
        roles: ["TRUSTEE"],
        status: "ACTIVE",
        note: "常來",
        nationalId: null,
        birthday: null,
        phone: null,
        mobile: null,
        email: null,
        mailingAddress: null,
        residentialAddress: null,
        residentialSameAsMailing: null,
      });
      const list = await ok<{
        lotteryDealerContacts: { items: PersonalRow[] };
      }>(api, viewer, CONTACTS, { input: { keyword: "關係人" } });
      const row = list.lotteryDealerContacts.items.find(
        (item) => item.id === id,
      );
      expect(row).toMatchObject({ mobile: null, nationalId: null });
    });

    it("關鍵字:沒有權限不比對手機與身分證字號", async () => {
      const id = await createContact({
        name: "手機搜尋人",
        mobile: "0933111222",
      });
      const contact = await contactAs(hq, id);
      expect(await contactIdsAs(hq, "0933111222")).toEqual([id]);
      expect(await contactIdsAs(hq, String(contact.nationalId))).toEqual([id]);
      expect(await contactIdsAs(viewer, "0933111222")).toEqual([]);
      expect(await contactIdsAs(viewer, String(contact.nationalId))).toEqual(
        [],
      );
      expect(await contactIdsAs(viewer, "手機搜尋人")).toEqual([id]);
    });

    it("寫入守門:沒有權限不能新增;編輯時送了聯絡資訊欄位 → FIELD_FORBIDDEN,其他欄位照常", async () => {
      expect(
        await errorOf(api, noPersonal, CREATE_CONTACT, {
          input: contactInput(["AGENT"]),
        }),
      ).toMatchObject({
        code: "FORBIDDEN",
        reason: "FIELD_FORBIDDEN",
        fields: ["nationalId"],
      });
      const id = await createContact();
      expect(
        await errorOf(api, noPersonal, UPDATE_CONTACT, {
          input: { id, birthday: null },
        }),
      ).toMatchObject({ reason: "FIELD_FORBIDDEN", fields: ["birthday"] });
      await ok(api, noPersonal, UPDATE_CONTACT, {
        input: { id, name: "改名的人", note: "改備註" },
      });
      expect(await contactAs(hq, id)).toMatchObject({
        name: "改名的人",
        note: "改備註",
        mobile: PERSONAL.mobile,
      });
    });

    it("稽核:聯絡資訊一律 [redacted]", async () => {
      const id = await createContact();
      const contact = await contactAs(hq, id);
      await ok(api, hq, UPDATE_CONTACT, {
        input: { id, mobile: "0955000111", name: "稽核的人" },
      });
      const logs = await auditsOf("lottery_dealer_contact", id);
      expect(logs[0]?.after).toMatchObject({
        name: "關係人",
        nationalId: "[redacted]",
        mobile: "[redacted]",
      });
      expect(logs[1]).toMatchObject({
        before: { mobile: "[redacted]", name: "關係人" },
        after: { mobile: "[redacted]", name: "稽核的人" },
      });
      const text = JSON.stringify(logs);
      expect(text).not.toContain(String(contact.nationalId));
      expect(text).not.toContain("0955000111");
      expect(text).not.toContain(PERSONAL.mobile);
    });
  });
});
