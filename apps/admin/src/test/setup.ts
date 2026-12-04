import "@testing-library/jest-dom/jest-globals";

import { afterAll, afterEach, beforeAll } from "@jest/globals";
import { configure } from "@testing-library/react";

import { server } from "./msw/server";
import { resetTestState } from "./reset-test-state";

// `findBy*` / `waitFor` 的預設 1 秒在 CI runner 上不夠:一頁可能串好幾個查詢(樹 → 單筆 → 清單),
// 每一段都要等 MSW 回來再重新渲染。放寬到 5 秒,理由同 preset 把 testTimeout 放寬到 15 秒(TEST-08);
// 逾時只影響「失敗要等多久」,成功的測試不會因此變慢。
configure({ asyncUtilTimeout: 5000 });

// TEST-03:前端 mock 在網路層 — 每個測試檔都掛 MSW,未被 handler 接住的請求直接視為錯誤
beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
});

// 每個測試後歸零(卸載、MSW handler、模組層單例的 store、網址列);內容見 `reset-test-state.ts`
afterEach(resetTestState);

afterAll(() => {
  server.close();
});
