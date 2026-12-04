import { fireEvent, screen, within } from "@testing-library/react";

import { WorkflowVersionStatus } from "@repo/graphql";

import { authWorld } from "@/test/msw/auth-handlers";
import { server } from "@/test/msw/server";
import {
  type WorkflowCatalogOptions,
  workflowCatalogHandlers,
} from "@/test/msw/workflow-catalog-handlers";
import {
  type WorkflowDesignWorld,
  type WorkflowDesignWorldOptions,
  workflowDesignWorld,
} from "@/test/msw/workflow-design-handlers";
import {
  WORKFLOWS_ROUTE,
  leaveWorkflowDefinition,
  workflowFragment,
  workflowVersionFragment,
  workflowsModules,
} from "@/test/msw/workflow-fixtures";
import { renderApp } from "@/test/render";
import { resetTestState } from "@/test/reset-test-state";

/**
 * 流程管理頁測試的共用場景(TEST-08:一份形狀,測試檔只寫行為)。三個旋鈕:模組權限、
 * 阻擋清單權限、假 api 的狀態(`world`)。
 */
export const WORKFLOWS_ALL = ["system.workflows.*"];

/** 客製流程「病假審核」:已發布第 1 版 + 一份以它為基底的草稿(修訂 1)。 */
export const defaultDesignOptions = (): WorkflowDesignWorldOptions => ({
  workflows: [workflowFragment()],
  versions: {
    leave_review: [
      workflowVersionFragment(leaveWorkflowDefinition(), { baseVersion: 1 }),
      workflowVersionFragment(leaveWorkflowDefinition(), {
        id: "wv-leave-1",
        version: 1,
        status: WorkflowVersionStatus.Published,
        changelog: "第一版",
      }),
    ],
  },
});

export interface WorkflowsSetup {
  path?: string;
  permissions?: readonly string[];
  blockedPermissions?: readonly string[];
  world?: WorkflowDesignWorldOptions;
  catalog?: WorkflowCatalogOptions;
}

export const renderWorkflows = ({
  path = WORKFLOWS_ROUTE,
  permissions = WORKFLOWS_ALL,
  blockedPermissions = [],
  world = defaultDesignOptions(),
  catalog,
}: WorkflowsSetup = {}): ReturnType<typeof renderApp> & {
  world: WorkflowDesignWorld;
} => {
  const design = workflowDesignWorld(world);
  server.use(
    ...authWorld({
      hasRefreshCookie: true,
      modules: workflowsModules(permissions, blockedPermissions),
    }).handlers,
    ...design.handlers,
    ...workflowCatalogHandlers(catalog),
  );
  return { ...renderApp({ path }), world: design };
};

/**
 * 等設計器掛好(流程圖的第一個節點出現)並回傳流程圖區塊。
 *
 * 從 render 到流程圖是一長串接力:登入(Refresh → Me → MyPreferences)→ 殼 → 懶載入的頁面 → 流程清單 →
 * 選中第一筆、詳情掛上 → 版本查詢 → 排版 → 流程圖 → 節點。依 TEST-08「多段接力載入」分段等,
 * 每一段各有 `findBy*` 的 5 秒,不讓整串擠在同一個 5 秒裡(CI 慢 runner 上偶發逾時的就是這一串)。
 */
export const findCanvas = async (): Promise<HTMLElement> => {
  // 第一段:選中流程的詳情掛上(流程名稱是 h1;代表頁面已從懶載入出來、清單已查完)
  await screen.findAllByRole("heading", { level: 1 });
  // 第二段:版本查完、流程圖區塊出現
  const canvas = await screen.findByRole("region", { name: "流程圖" });
  // 第三段:排版完、節點畫出來
  await within(canvas).findByRole("group", { name: "直屬主管" });
  return canvas;
};

/**
 * 每個測試檔的 `beforeAll`:先把流程管理頁完整渲染一次(等到流程圖)再歸零,第一個測試才不必付一次性的暖機成本。
 *
 * 只 `await import("./WorkflowsPage")`(TEST-08 的 preload)不夠:模組雖已載好,`React.lazy` 第一次渲染仍會
 * suspend(`import()` 每次都回一個新的 pending promise),React 19 再把 Suspense 從 fallback 換回內容節流 300ms
 * (`FALLBACK_THROTTLE_MS`);殼、MUI、React Flow 第一次渲染的 JIT 暖機也落在同一個測試。實測同一個檔裡第一個
 * 測試的 `findCanvas` 是之後測試的 1.5–3 倍,CI 上偶發超過 `findBy*` 的 5 秒。lazy 元件解析過一次後,
 * 同一個測試檔(同一份模組登記)之後的渲染就不再 suspend。
 */
export const warmUpWorkflowsPage = async (): Promise<void> => {
  renderWorkflows();
  await findCanvas();
  resetTestState();
};

/** 屬性面板。 */
export const propertiesPanel = (): HTMLElement =>
  screen.getByRole("region", { name: "屬性" });

/**
 * 點流程圖上的節點(選取):React Flow 的節點掛了 d3-drag,userEvent 的指標事件會讓 d3 讀
 * `event.view.document` 而在 jsdom 炸掉;點選只需要 click,用 `fireEvent.click`。
 * 拖拉的放置判斷另有純函式測試(`lib/base/workflow/flow-drop.test.ts`),畫面上用「上移 / 下移 / 移到分支」。
 */
export const clickNode = (canvas: HTMLElement, name: string): void => {
  fireEvent.click(within(canvas).getByRole("group", { name }));
};
