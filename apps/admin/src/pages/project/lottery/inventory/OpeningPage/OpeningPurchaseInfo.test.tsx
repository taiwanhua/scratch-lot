import { describe, expect, it } from "@jest/globals";
import { screen, waitFor, within } from "@testing-library/react";

import { ALL_INVENTORY_PERMISSIONS } from "@/test/msw/project/lottery/inventory-fixtures";
import { masterDataOrgs } from "@/test/msw/project/lottery/master-data-fixtures";
import {
  OPENING_PERMISSION,
  type OpeningScanResult,
  openingCandidate,
} from "@/test/msw/project/lottery/opening-handlers";

import { renderInventory } from "../inventory-test-support";

const { storeA } = masterDataOrgs;
const PATH = `/inventory/opening-page?org=${storeA.id}`;

const scanResult: OpeningScanResult = {
  __typename: "LotteryOpeningScanPayload",
  bookNo: "0056601",
  topTicketNo: "001",
  hasGameCode: true,
  candidates: [openingCandidate()],
};

const openStepThree = async () => {
  const rendered = renderInventory({
    path: PATH,
    openingPage: true,
    permissions: [...ALL_INVENTORY_PERMISSIONS, OPENING_PERMISSION],
    scans: { "556-056601-001": scanResult },
  });
  const { user } = rendered;
  await user.type(
    await screen.findByRole("textbox", { name: "刷條碼建檔" }),
    "556-056601-001{Enter}",
  );
  await user.click(await screen.findByRole("button", { name: "下一步" }));
  expect(
    await screen.findByText("沒填的寫「導入前既有」,合格銷售顯示「不確定」。"),
  ).toBeInTheDocument();
  return rendered;
};

const confirm = async (
  user: Awaited<ReturnType<typeof openStepThree>>["user"],
) => {
  await user.click(screen.getByRole("button", { name: "建檔" }));
  const dialog = await screen.findByRole("dialog", {
    name: "建檔 556-056601?",
  });
  await user.click(
    within(dialog).getByRole("checkbox", { name: "我已對過實體" }),
  );
  await user.click(within(dialog).getByRole("button", { name: "建檔" }));
};

/**
 * 期初建檔第 ③ 步的批購甲類、批購日(期初建檔規格 5.3;Figma OP-02c-2):選填,有填就送給 api;
 * 沒填就不帶(= 導入前既有,合格銷售不確定)。
 */
describe("期初建檔:批購甲類、批購日(選填)", () => {
  it("選甲類、填批購日 → 一起送出(批購日 = 租戶時區那天 00:00)", async () => {
    const { user, opening } = await openStepThree();
    await user.click(screen.getByRole("combobox", { name: "批購甲類(選填)" }));
    await user.click(
      await screen.findByRole("option", { name: "林大同 #22223333" }),
    );
    await user.click(screen.getByRole("group", { name: /^批購日/ }));
    await user.keyboard("20261120");
    await confirm(user);
    await waitFor(() => {
      expect(opening.inputs.create).toHaveLength(1);
    });
    expect(opening.inputs.create[0]).toMatchObject({
      purchaseDealerId: "d-2",
      purchasedAt: "2026-11-19T16:00:00.000Z",
    });
  });

  it("沒填 → 不帶批購甲類與批購日", async () => {
    const { user, opening } = await openStepThree();
    await confirm(user);
    await waitFor(() => {
      expect(opening.inputs.create).toHaveLength(1);
    });
    expect(opening.inputs.create[0]).toMatchObject({
      purchaseDealerId: null,
      purchasedAt: null,
    });
  });
});
