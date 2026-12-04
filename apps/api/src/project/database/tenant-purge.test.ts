import { describe, expect, it } from "@jest/globals";

import { TENANT_PURGE } from "../../database/database.module";
import { resolveTenantPurgePlan } from "../../database/tenant-purge";
import {
  PROJECT_TENANT_PURGE_FILE_FIELDS,
  PROJECT_TENANT_PURGE_REGISTRATIONS,
} from "./tenant-purge";

/**
 * 專案表的 `files`(清空租戶時一起刪的上傳物件;底座的核對在 `database/tenant-purge.test.ts`)。
 * 新增會存上傳路徑的專案表時,在 `PROJECT_TENANT_PURGE_FILE_FIELDS` 與這裡同 PR 加。
 */
describe("專案的清空登記:上傳檔案欄位", () => {
  it("只有存上傳路徑的專案表宣告 files,而且組進清空計畫", () => {
    const projectCollections = new Set(
      PROJECT_TENANT_PURGE_REGISTRATIONS.map(
        (registration) => registration.collection,
      ),
    );
    const plan = resolveTenantPurgePlan(TENANT_PURGE);
    expect(
      plan.steps
        .filter(
          (step) =>
            projectCollections.has(step.collection) && step.files.length > 0,
        )
        .map((step) => [step.collection, step.files])
        .toSorted(([left], [right]) =>
          String(left).localeCompare(String(right), "zh-Hant"),
        ),
    ).toEqual([
      ["lottery_unredeemed_prizes", ["photoPath"]],
      ["schedule_attendance_punches", ["photoPath"]],
    ]);
    expect(Object.keys(PROJECT_TENANT_PURGE_FILE_FIELDS)).toHaveLength(2);
  });
});
