import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { Types } from "mongoose";

import {
  type AuthTestApp,
  startAuthTestApp,
} from "../../../auth/test-support/auth-app";
import { createOrg } from "../../../auth/test-support/fixtures";
import { HOOK_TIMEOUT_MS } from "../../../database/test-support/mongo-connection";
import { LOTTERY_DEALERS_COLLECTION } from "../../database/lottery-dealers/lottery-dealer.schema";
import { LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION } from "../../database/lottery-dealers/lottery-farm-association-lock.schema";
import {
  CREATE_DEALER,
  DEALER,
  DEALERS,
  type DealerRow,
  KEYS,
  P,
  UPDATE_DEALER,
  dealerInput,
  dealersToken,
  errorOf,
  ok,
  seedDealersAuthorization,
} from "./test-support/dealers-fixtures";

interface AssociationRow {
  id: string;
  name: string | null;
  address: string | null;
  phone: string | null;
  status: string;
  note: string | null;
  boundDealerCount: number;
  ownerOrgName: string | null;
  shareOrgs: { orgId: string; includeDescendants: boolean }[];
  isShared: boolean;
  abilities: { canEdit: boolean };
}

interface SameName {
  id: string;
  name: string;
  phone: string | null;
}

const FIELDS = /* GraphQL */ `
  fragment TestFarmFields on LotteryFarmAssociation {
    id
    name
    address
    phone
    status
    note
    boundDealerCount
    ownerOrgName
    shareOrgs {
      orgId
      includeDescendants
    }
    isShared
    abilities {
      canEdit
    }
  }
`;
const CREATE = /* GraphQL */ `
  ${FIELDS}
  mutation TestCreate($input: CreateLotteryFarmAssociationInput!) {
    createLotteryFarmAssociation(input: $input) {
      item {
        ...TestFarmFields
      }
    }
  }
`;
const UPDATE = /* GraphQL */ `
  ${FIELDS}
  mutation TestUpdate($input: UpdateLotteryFarmAssociationInput!) {
    updateLotteryFarmAssociation(input: $input) {
      item {
        ...TestFarmFields
      }
    }
  }
`;
const DELETE = /* GraphQL */ `
  mutation TestDelete($input: DeleteLotteryFarmAssociationInput!) {
    deleteLotteryFarmAssociation(input: $input) {
      success
      deletedId
    }
  }
`;
const ONE = /* GraphQL */ `
  ${FIELDS}
  query TestOne($id: ID!) {
    lotteryFarmAssociation(id: $id) {
      item {
        ...TestFarmFields
      }
    }
  }
`;
const LIST = /* GraphQL */ `
  ${FIELDS}
  query TestList($input: LotteryFarmAssociationsInput!) {
    lotteryFarmAssociations(input: $input) {
      items {
        ...TestFarmFields
      }
      totalCount
    }
  }
`;
const SAME_NAMES = /* GraphQL */ `
  query TestSameNames($input: LotteryFarmAssociationSameNamesInput!) {
    lotteryFarmAssociationSameNames(input: $input) {
      items {
        id
        name
        phone
      }
    }
  }
`;

const NOT_FOUND = { code: "NOT_FOUND" };
const FORBIDDEN = { code: "FORBIDDEN" };
const IN_USE = {
  code: "VALIDATION_FAILED",
  reason: "FARM_ASSOCIATION_IN_USE",
  fields: ["id"],
};

describe("農會(客戶回饋 2026-12)", () => {
  let api: AuthTestApp;
  let tenantId: Types.ObjectId;
  let branchA: Types.ObjectId;
  let branchB: Types.ObjectId;
  let otherTenant: Types.ObjectId;
  /** 總部管理:經銷商管理與農會全部。 */
  let hq: string;
  /** 店長(中山店):綁農會分頁,沒有新增 / 編輯。 */
  let managerA: string;
  /** 中山店 / 信義店,經銷商與農會都能新增編輯。 */
  let editorA: string;
  let editorB: string;
  /** 綁了經銷商管理、沒綁農會分頁。 */
  let dealersOnly: string;
  let otherHq: string;

  beforeAll(async () => {
    api = await startAuthTestApp("lottery_farm_associations_test");
    const { connection } = api;
    await seedDealersAuthorization(connection);
    tenantId = await createOrg(connection, {
      name: "好運彩券行",
      settings: { visibility: "subtree" },
    });
    branchA = await createOrg(connection, {
      name: "中山店",
      parentId: tenantId,
    });
    branchB = await createOrg(connection, {
      name: "信義店",
      parentId: tenantId,
    });
    otherTenant = await createOrg(connection, { name: "別家彩券行" });
    const modules = [KEYS.list, KEYS.viewPage, KEYS.farmAssociations];
    const everything = [P.all, P.showPersonal, P.farmAll];
    const token = (
      orgId: Types.ObjectId,
      permissionKeys: readonly string[],
      moduleKeys: readonly string[] = modules,
      ownerOrgId: Types.ObjectId = tenantId,
    ) =>
      dealersToken(api, connection, {
        orgId,
        ownerOrgId,
        moduleKeys,
        permissionKeys,
      });
    hq = await token(tenantId, everything);
    managerA = await token(branchA, []);
    editorA = await token(branchA, everything);
    editorB = await token(branchB, everything);
    dealersOnly = await token(tenantId, [P.all], [KEYS.list, KEYS.viewPage]);
    otherHq = await token(otherTenant, everything, modules, otherTenant);
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    await api.close();
  }, HOOK_TIMEOUT_MS);

  const create = async (
    extra: Record<string, unknown> = {},
    token = hq,
  ): Promise<AssociationRow> => {
    const data = await ok<{
      createLotteryFarmAssociation: { item: AssociationRow };
    }>(api, token, CREATE, { input: { name: "三重區農會", ...extra } });
    return data.createLotteryFarmAssociation.item;
  };
  const update = async (
    input: Record<string, unknown>,
    token = hq,
  ): Promise<AssociationRow> => {
    const data = await ok<{
      updateLotteryFarmAssociation: { item: AssociationRow };
    }>(api, token, UPDATE, { input });
    return data.updateLotteryFarmAssociation.item;
  };
  const remove = (id: string, token = hq) =>
    ok(api, token, DELETE, { input: { id } });
  const one = async (id: string, token = hq): Promise<AssociationRow> => {
    const data = await ok<{ lotteryFarmAssociation: { item: AssociationRow } }>(
      api,
      token,
      ONE,
      { id },
    );
    return data.lotteryFarmAssociation.item;
  };
  const listIds = async (input: Record<string, unknown>): Promise<string[]> => {
    const data = await ok<{
      lotteryFarmAssociations: { items: AssociationRow[] };
    }>(api, hq, LIST, { input });
    return data.lotteryFarmAssociations.items.map((row) => row.id);
  };
  const sameNames = async (
    input: Record<string, unknown>,
    token = hq,
  ): Promise<SameName[]> => {
    const data = await ok<{
      lotteryFarmAssociationSameNames: { items: SameName[] };
    }>(api, token, SAME_NAMES, { input });
    return data.lotteryFarmAssociationSameNames.items;
  };
  const createError = (input: Record<string, unknown>, token = hq) =>
    errorOf(api, token, CREATE, { input });
  const updateError = (input: Record<string, unknown>, token = hq) =>
    errorOf(api, token, UPDATE, { input });
  const deleteError = (id: string, token = hq) =>
    errorOf(api, token, DELETE, { input: { id } });

  const createDealer = async (
    type: "A" | "B",
    extra: Record<string, unknown> = {},
    token = hq,
  ): Promise<DealerRow> => {
    const data = await ok<{ createLotteryDealer: { item: DealerRow } }>(
      api,
      token,
      CREATE_DEALER,
      { input: dealerInput(type, extra) },
    );
    return data.createLotteryDealer.item;
  };
  const updateDealer = async (
    input: Record<string, unknown>,
    token = hq,
  ): Promise<DealerRow> => {
    const data = await ok<{ updateLotteryDealer: { item: DealerRow } }>(
      api,
      token,
      UPDATE_DEALER,
      { input },
    );
    return data.updateLotteryDealer.item;
  };
  const dealer = async (id: string, token = hq): Promise<DealerRow> => {
    const data = await ok<{ lotteryDealer: { item: DealerRow } }>(
      api,
      token,
      DEALER,
      { id },
    );
    return data.lotteryDealer.item;
  };
  const lockVersion = async (id: string): Promise<number | undefined> => {
    const lock = await api.connection
      .collection(LOTTERY_FARM_ASSOCIATION_LOCKS_COLLECTION)
      .findOne<{ version: number }>({
        farmAssociationId: new Types.ObjectId(id),
      });
    return lock?.version;
  };

  describe("新增 / 編輯 / 刪除", () => {
    it("欄位全部選填:什麼都不填也能新增,預設啟用、沒有綁定、所屬組織 = 建立時的組織", async () => {
      const data = await ok<{
        createLotteryFarmAssociation: { item: AssociationRow };
      }>(api, hq, CREATE, { input: {} });
      expect(data.createLotteryFarmAssociation.item).toMatchObject({
        name: null,
        address: null,
        phone: null,
        status: "ACTIVE",
        boundDealerCount: 0,
        ownerOrgName: "好運彩券行",
        isShared: false,
        abilities: { canEdit: true },
      });
      // 新增時同一個交易建好守門文件(版本號 0)
      expect(await lockVersion(data.createLotteryFarmAssociation.item.id)).toBe(
        0,
      );
    });

    it.each([
      ["名稱超過 30 字", { name: "會".repeat(31) }, ["name"]],
      ["電話有非數字", { phone: "02-29812345" }, ["phone"]],
      ["電話超過 15 字", { phone: "1".repeat(16) }, ["phone"]],
      ["地址超過 60 字", { address: "路".repeat(61) }, ["address"]],
      ["備註超過 1000 字", { note: "記".repeat(1001) }, ["note"]],
    ])("%s → VALIDATION_FAILED", async (_name, input, fields) => {
      expect(await createError(input)).toMatchObject({
        code: "VALIDATION_FAILED",
        fields,
      });
    });

    it("編輯:缺席 = 不動、null = 清空(名稱也能清)、狀態 null 視同缺席", async () => {
      const row = await create({
        name: " 蘆洲區農會 ",
        phone: "0229812345",
        address: "新北市蘆洲區",
      });
      expect(row.name).toBe("蘆洲區農會");
      const edited = await update({
        id: row.id,
        name: null,
        phone: null,
        status: null,
      });
      expect(edited).toMatchObject({
        name: null,
        phone: null,
        address: "新北市蘆洲區",
        status: "ACTIVE",
      });
    });

    it("每次異動都寫稽核:新增、編輯、刪除", async () => {
      const row = await create({ name: "稽核農會" });
      await update({ id: row.id, note: "每月對帳" });
      await remove(row.id);
      const logs = await api.connection
        .collection("audit_logs")
        .find({ targetType: "lottery_farm_association" })
        .toArray();
      const mine = logs.filter((log) => String(log.targetId) === row.id);
      expect(mine.map((log) => String(log.action))).toEqual([
        "lottery-farm-association.create",
        "lottery-farm-association.edit",
        "lottery-farm-association.delete",
      ]);
      expect(mine[1]).toMatchObject({
        before: { note: null },
        after: { note: "每月對帳" },
      });
    });

    it("沒有綁定可以刪除(軟刪除),刪除後查不到", async () => {
      const row = await create({ name: "可刪農會" });
      await remove(row.id);
      expect(await errorOf(api, hq, ONE, { id: row.id })).toMatchObject(
        NOT_FOUND,
      );
    });
  });

  describe("同名與清單", () => {
    it("同名只提醒、不擋:整個租戶的同名農會(名稱、電話),排除自己、已刪除、別租戶;看不到的不給電話", async () => {
      const first = await create({ name: "同名農會", phone: "0229812345" });
      const second = await create({ name: "同名農會" });
      await create({ name: "同名農會" }, otherHq);
      const removed = await create({ name: "同名農會" });
      await remove(removed.id);
      const secondRow = { id: second.id, name: "同名農會", phone: null };
      expect(await sameNames({ name: " 同名農會 " })).toEqual([
        { id: first.id, name: "同名農會", phone: "0229812345" },
        secondRow,
      ]);
      expect(
        await sameNames({ name: "同名農會", excludeId: first.id }),
      ).toEqual([secondRow]);
      expect(await sameNames({ name: "同名農會" }, editorB)).toEqual([
        { id: first.id, name: "同名農會", phone: null },
        secondRow,
      ]);
      expect(await sameNames({ name: " " })).toEqual([]);
    });

    it("關鍵字比對名稱、地址、電話;篩選狀態", async () => {
      const row = await create({
        name: "關鍵字(甲)農會",
        address: "台中市豐原區中正路",
        phone: "0425271234",
      });
      const stopped = await create({
        name: "關鍵字乙農會",
        status: "INACTIVE",
      });
      for (const keyword of ["字(甲)", "豐原區", "25271234"]) {
        expect(await listIds({ keyword })).toEqual([row.id]);
      }
      expect(await listIds({ keyword: "關鍵字", status: "INACTIVE" })).toEqual([
        stopped.id,
      ]);
    });
  });

  describe("甲類綁定", () => {
    it("甲類選填農會:詳情回農會參照、清單可依農會篩選、綁定數照算;解除綁定 = null", async () => {
      const association = await create({ name: "綁定農會" });
      const bound = await createDealer("A", {
        farmAssociationId: association.id,
      });
      expect(bound.farmAssociation).toEqual({
        id: association.id,
        name: "綁定農會",
        status: "ACTIVE",
      });
      await createDealer("A");
      const data = await ok<{ lotteryDealers: { items: DealerRow[] } }>(
        api,
        hq,
        DEALERS,
        { input: { type: "A", farmAssociationId: association.id } },
      );
      expect(data.lotteryDealers.items.map((row) => row.id)).toEqual([
        bound.id,
      ]);
      expect(await one(association.id)).toMatchObject({ boundDealerCount: 1 });
      const released = await updateDealer({
        id: bound.id,
        farmAssociationId: null,
      });
      expect(released.farmAssociation).toBeNull();
      expect(await one(association.id)).toMatchObject({ boundDealerCount: 0 });
    });

    it("乙類不能選農會 → NOT_FOR_TYPE;不存在 → REFERENCE_NOT_FOUND", async () => {
      const association = await create({ name: "乙類不能選" });
      expect(
        await errorOf(api, hq, CREATE_DEALER, {
          input: dealerInput("B", { farmAssociationId: association.id }),
        }),
      ).toMatchObject({
        code: "VALIDATION_FAILED",
        reason: "NOT_FOR_TYPE",
        fields: ["farmAssociationId"],
      });
      expect(
        await errorOf(api, hq, CREATE_DEALER, {
          input: dealerInput("A", {
            farmAssociationId: String(new Types.ObjectId()),
          }),
        }),
      ).toMatchObject({
        reason: "REFERENCE_NOT_FOUND",
        fields: ["farmAssociationId"],
      });
    });

    it("停用的農會不能新選(FARM_ASSOCIATION_INACTIVE),已綁的照常、改其他欄位不受影響", async () => {
      const association = await create({ name: "要停用的農會" });
      const bound = await createDealer("A", {
        farmAssociationId: association.id,
      });
      await update({ id: association.id, status: "INACTIVE" });
      expect(
        await errorOf(api, hq, CREATE_DEALER, {
          input: dealerInput("A", { farmAssociationId: association.id }),
        }),
      ).toMatchObject({ reason: "FARM_ASSOCIATION_INACTIVE" });
      const edited = await updateDealer({
        id: bound.id,
        note: "照常",
        farmAssociationId: association.id,
      });
      expect(edited.farmAssociation).toMatchObject({ status: "INACTIVE" });
    });

    it("稽核記下農會 id(新增與換農會)", async () => {
      const first = await create({ name: "稽核甲農會" });
      const second = await create({ name: "稽核乙農會" });
      const row = await createDealer("A", { farmAssociationId: first.id });
      await updateDealer({ id: row.id, farmAssociationId: second.id });
      const logs = await api.connection
        .collection("audit_logs")
        .find({ targetType: "lottery_dealer" })
        .toArray();
      const mine = logs.filter((log) => String(log.targetId) === row.id);
      expect(mine[0]).toMatchObject({
        after: { farmAssociationId: first.id },
      });
      expect(mine.at(-1)).toMatchObject({
        before: { farmAssociationId: first.id },
        after: { farmAssociationId: second.id },
      });
    });
  });

  describe("被綁定不能刪除 + 版本號", () => {
    it("有甲類綁定 → FARM_ASSOCIATION_IN_USE(只能停用);解除後可以刪", async () => {
      const association = await create({ name: "被綁的農會" });
      const bound = await createDealer("A", {
        farmAssociationId: association.id,
      });
      expect(await deleteError(association.id)).toMatchObject(IN_USE);
      const stopped = await update({ id: association.id, status: "INACTIVE" });
      expect(stopped.status).toBe("INACTIVE");
      await updateDealer({ id: bound.id, farmAssociationId: null });
      await remove(association.id);
    });

    it("綁定的甲類是刪除者看不到的也算(整個租戶);甲類的人看得到農會名稱,即使農會沒共用給他", async () => {
      // 信義店建、共用給中山店;中山店的甲類綁它
      const association = await create(
        { name: "信義店的農會", shareOrgs: [{ orgId: String(branchA) }] },
        editorB,
      );
      const bound = await createDealer(
        "A",
        { farmAssociationId: association.id },
        editorA,
      );
      expect(await deleteError(association.id, editorB)).toMatchObject(IN_USE);
      // 取消共用:中山店看不到農會了,但看得到甲類就看得到它綁的農會名稱
      await update({ id: association.id, shareOrgs: [] }, editorB);
      expect(
        await errorOf(api, editorA, ONE, { id: association.id }),
      ).toMatchObject(NOT_FOUND);
      expect(await dealer(bound.id, editorA)).toMatchObject({
        farmAssociation: { name: "信義店的農會" },
      });
    });

    it("綁定與刪除都會把版本號加 1;沒換農會不加", async () => {
      const association = await create({ name: "版本號農會" });
      expect(await lockVersion(association.id)).toBe(0);
      const row = await createDealer("A", {
        farmAssociationId: association.id,
      });
      expect(await lockVersion(association.id)).toBe(1);
      await updateDealer({ id: row.id, note: "沒換農會" });
      await updateDealer({ id: row.id, farmAssociationId: association.id });
      expect(await lockVersion(association.id)).toBe(1);
      await updateDealer({ id: row.id, farmAssociationId: null });
      await remove(association.id);
      expect(await lockVersion(association.id)).toBe(2);
    });

    it("刪除與綁定同時發生:不會兩邊都成功(不留下綁在已刪除農會上的甲類)", async () => {
      for (let round = 0; round < 5; round += 1) {
        const association = await create({ name: `同時農會 ${String(round)}` });
        const target = await createDealer("A");
        const [deleted, bound] = await Promise.all([
          api.graphql(
            DELETE,
            { input: { id: association.id } },
            { accessToken: hq },
          ),
          api.graphql(
            UPDATE_DEALER,
            { input: { id: target.id, farmAssociationId: association.id } },
            { accessToken: hq },
          ),
        ]);
        const isDeleted = deleted.errors === undefined;
        const isBound = bound.errors === undefined;
        expect(isDeleted).not.toBe(isBound);
        if (isDeleted) {
          expect(bound.errors?.[0]?.extensions).toMatchObject({
            reason: "REFERENCE_NOT_FOUND",
          });
        } else {
          expect(deleted.errors?.[0]?.extensions).toMatchObject(IN_USE);
        }
        const stored = await api.connection
          .collection(LOTTERY_DEALERS_COLLECTION)
          .findOne<{ farmAssociationId: Types.ObjectId | null }>({
            _id: new Types.ObjectId(target.id),
          });
        expect(stored?.farmAssociationId === null).toBe(isDeleted);
      }
    });

    it("索引:經銷商有 (tenantId, farmAssociationId)", async () => {
      const indexes = await api.connection
        .collection(LOTTERY_DEALERS_COLLECTION)
        .indexes();
      expect(
        indexes.some(
          (index) =>
            JSON.stringify(index.key) ===
            JSON.stringify({ tenantId: 1, farmAssociationId: 1 }),
        ),
      ).toBe(true);
    });
  });

  describe("權限與資料共用", () => {
    it("沒綁農會分頁 → FORBIDDEN(綁了經銷商管理也一樣)", async () => {
      expect(
        await errorOf(api, dealersOnly, LIST, { input: {} }),
      ).toMatchObject(FORBIDDEN);
      expect(await createError({}, dealersOnly)).toMatchObject(FORBIDDEN);
    });

    it("店長(只綁分頁):只能看,不能新增 / 編輯 / 刪除,也不能查同名", async () => {
      const row = await create({
        name: "共用給中山店的農會",
        shareOrgs: [{ orgId: String(branchA) }],
      });
      expect(await one(row.id, managerA)).toMatchObject({
        abilities: { canEdit: false },
      });
      expect(await createError({}, managerA)).toMatchObject(FORBIDDEN);
      expect(
        await updateError({ id: row.id, note: "x" }, managerA),
      ).toMatchObject(FORBIDDEN);
      expect(await deleteError(row.id, managerA)).toMatchObject(FORBIDDEN);
      expect(
        await errorOf(api, managerA, SAME_NAMES, {
          input: { name: "共用給中山店的農會" },
        }),
      ).toMatchObject(FORBIDDEN);
    });

    it("可見範圍與共用:分店建的總部看得到、別家分店看不到;共用進來的只能看(編輯、刪除 NOT_FOUND)", async () => {
      const fromB = await create({ name: "信義店建的" }, editorB);
      expect(await one(fromB.id)).toMatchObject({ ownerOrgName: "信義店" });
      expect(await errorOf(api, editorA, ONE, { id: fromB.id })).toMatchObject(
        NOT_FOUND,
      );
      const shared = await create({
        name: "共用農會",
        shareOrgs: [{ orgId: String(branchB) }],
      });
      expect(await one(shared.id, editorB)).toMatchObject({
        isShared: true,
        abilities: { canEdit: false },
      });
      expect(
        await updateError({ id: shared.id, note: "x" }, editorB),
      ).toMatchObject(NOT_FOUND);
      expect(await deleteError(shared.id, editorB)).toMatchObject(NOT_FOUND);
      expect(await errorOf(api, otherHq, ONE, { id: shared.id })).toMatchObject(
        NOT_FOUND,
      );
    });

    it("共用進來的農會可以給自己的甲類選", async () => {
      const shared = await create({
        name: "總部共用給信義店",
        shareOrgs: [{ orgId: String(branchB) }],
      });
      const row = await createDealer(
        "A",
        { farmAssociationId: shared.id },
        editorB,
      );
      expect(row.farmAssociation?.name).toBe("總部共用給信義店");
    });
  });
});
