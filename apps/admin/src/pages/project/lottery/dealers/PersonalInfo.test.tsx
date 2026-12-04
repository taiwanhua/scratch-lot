import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import {
  contactFixtures,
  dealerFixtures,
} from "@/test/msw/project/dealers-fixtures";
import { setupFakeViewport } from "@/test/viewport";

import { DEALERS_TEST_ROUTES, renderDealers } from "./dealers-test-support";

setupFakeViewport();

/** 沒有 `dealers.show-personal-info`:其他權限照總部管理(新增、編輯、兩組批購基準日)。 */
const NO_PERSONAL = [
  "dealers.create",
  "dealers.edit",
  "dealers.show-last-purchase-base-date",
  "dealers.edit-last-purchase-base-date",
  "dealers.show-last-self-purchase-base-date",
  "dealers.edit-last-self-purchase-base-date",
];

/** 沒有 `dealers.contacts.show-contact-info`。 */
const NO_CONTACT_INFO = ["dealers.contacts.create", "dealers.contacts.edit"];

/** api 對沒有權限的人不回個資(欄位缺席 = null);假 api 照樣回 null。 */
const dealersWithoutPersonal = dealerFixtures.map((dealer) => ({
  ...dealer,
  nationalId: null,
  birthday: null,
  phone: null,
  mobile: null,
  email: null,
  mailingAddress: null,
  residentialAddress: null,
  residentialSameAsMailing: null,
}));

const contactsWithoutInfo = contactFixtures.map((contact) => ({
  ...contact,
  nationalId: null,
  birthday: null,
  phone: null,
  mobile: null,
  email: null,
  mailingAddress: null,
  residentialAddress: null,
  residentialSameAsMailing: null,
}));

/** 經銷商「基本資訊」與關係人「聯絡資訊」的個資權限(Figma DE-01-2、DE-03-2、DE-04-2、DE-08-2、DE-08-3)。 */
describe("個資權限", () => {
  describe("經銷商的基本資訊(dealers.show-personal-info)", () => {
    it("列表:沒有權限時關鍵字提示不含身分證、看不到 [+ 新增經銷商](身分證字號必填)", async () => {
      renderDealers({ permissions: NO_PERSONAL });
      await screen.findByRole("row", { name: /陳志明/ });
      expect(
        screen.getByRole("textbox", { name: "關鍵字(證號、姓名)" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "+ 新增經銷商" }),
      ).not.toBeInTheDocument();
    });

    it("列表:有權限時關鍵字提示含身分證", async () => {
      renderDealers();
      await screen.findByRole("row", { name: /陳志明/ });
      expect(
        screen.getByRole("textbox", { name: "關鍵字(證號、姓名、身分證)" }),
      ).toBeInTheDocument();
    });

    it("詳情:沒有權限時基本資訊整塊不顯示,備註另成一塊照樣看得到", async () => {
      const { user } = renderDealers({
        path: `${DEALERS_TEST_ROUTES.viewPage}/dealer-a-1`,
        permissions: NO_PERSONAL,
        world: {
          dealers: dealersWithoutPersonal.map((dealer) => ({
            ...dealer,
            note: "老客戶,週三來",
          })),
        },
      });
      await screen.findByRole("heading", { name: /陳志明/ });
      expect(
        screen.queryByRole("region", { name: "基本資訊" }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /^備註/ }));
      expect(await screen.findByText("老客戶,週三來")).toBeInTheDocument();
      expect(screen.queryByText("身分證字號")).not.toBeInTheDocument();
    });

    it("詳情:有權限時基本資訊照常(身分證字號、手機)", async () => {
      const { user } = renderDealers({
        path: `${DEALERS_TEST_ROUTES.viewPage}/dealer-a-1`,
      });
      await screen.findByRole("heading", { name: /陳志明/ });
      await user.click(screen.getByRole("button", { name: /^基本資訊/ }));
      expect(await screen.findByText("身分證字號")).toBeInTheDocument();
      expect(
        screen.getByText(dealerFixtures[0]?.nationalId ?? ""),
      ).toBeInTheDocument();
    });

    it("編輯頁:沒有權限時基本資訊不顯示,備註照樣能改,送出不帶任何個資欄位", async () => {
      const { user, fake } = renderDealers({
        path: `${DEALERS_TEST_ROUTES.editPage}/dealer-a-1`,
        permissions: NO_PERSONAL,
        world: { dealers: dealersWithoutPersonal },
      });
      await screen.findByRole("textbox", { name: /姓名/ });
      expect(
        screen.queryByRole("textbox", { name: /身分證字號/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("textbox", { name: /手機/ }),
      ).not.toBeInTheDocument();
      const note = screen.getByRole("textbox", { name: "備註" });
      await user.type(note, "改備註");
      await user.click(screen.getByRole("button", { name: "儲存" }));
      await waitFor(() => {
        expect(fake.inputs.updateLotteryDealer).toEqual([
          { id: "dealer-a-1", note: "改備註" },
        ]);
      });
    });
  });

  describe("關係人的聯絡資訊(dealers.contacts.show-contact-info)", () => {
    it("列表:沒有權限時沒有手機欄、關鍵字只比對姓名、看不到 [+ 新增關係人]", async () => {
      const { user } = renderDealers({
        contactPermissions: NO_CONTACT_INFO,
        world: { contacts: contactsWithoutInfo },
      });
      await screen.findByRole("row", { name: /陳志明/ });
      await user.click(screen.getByRole("tab", { name: "關係人" }));
      const table = await screen.findByRole("table", { name: /關係人/ });
      await within(table).findByRole("row", { name: /陳小芳/ });
      expect(
        within(table).queryByRole("columnheader", { name: /^手機/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole("textbox", { name: "關鍵字(姓名)" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "+ 新增關係人" }),
      ).not.toBeInTheDocument();
    });

    it("列表:有權限時有手機欄", async () => {
      const { user } = renderDealers();
      await screen.findByRole("row", { name: /陳志明/ });
      await user.click(screen.getByRole("tab", { name: "關係人" }));
      const table = await screen.findByRole("table", { name: /關係人/ });
      expect(
        await within(table).findByRole("columnheader", { name: /^手機/ }),
      ).toBeInTheDocument();
    });

    it("詳情:身分證字號、生日排在聯絡資訊(不在基本資料)", async () => {
      renderDealers({
        path: `${DEALERS_TEST_ROUTES.contactViewPage}/contact-1`,
      });
      await screen.findByRole("heading", { name: "陳小芳" });
      const info = screen.getByRole("region", { name: "聯絡資訊" });
      expect(within(info).getByText("身分證字號")).toBeInTheDocument();
      expect(within(info).getByText("生日")).toBeInTheDocument();
      const basic = screen.getByRole("region", { name: "基本資料" });
      expect(within(basic).queryByText("身分證字號")).not.toBeInTheDocument();
    });

    it("詳情:沒有權限時聯絡資訊整塊不顯示,備註照常", async () => {
      renderDealers({
        path: `${DEALERS_TEST_ROUTES.contactViewPage}/contact-1`,
        contactPermissions: NO_CONTACT_INFO,
        world: { contacts: contactsWithoutInfo },
      });
      await screen.findByRole("heading", { name: "陳小芳" });
      expect(
        screen.queryByRole("region", { name: "聯絡資訊" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^備註/ })).toBeInTheDocument();
      expect(screen.queryByText("身分證字號")).not.toBeInTheDocument();
    });

    it("編輯頁:沒有權限時沒有聯絡資訊欄位,改姓名只送姓名", async () => {
      const { user, fake } = renderDealers({
        path: `${DEALERS_TEST_ROUTES.contactEditPage}/contact-1`,
        contactPermissions: NO_CONTACT_INFO,
        world: { contacts: contactsWithoutInfo },
      });
      const name = await screen.findByRole("textbox", { name: /姓名/ });
      expect(
        screen.queryByRole("textbox", { name: /身分證字號/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("textbox", { name: /手機/ }),
      ).not.toBeInTheDocument();
      await user.type(name, "二");
      await user.click(screen.getByRole("button", { name: "儲存" }));
      await waitFor(() => {
        expect(fake.inputs.updateLotteryDealerContact).toEqual([
          { id: "contact-1", name: "陳小芳二" },
        ]);
      });
    });
  });
});
