import { beforeAll } from "@jest/globals";
import { screen, within } from "@testing-library/react";

import type { FormDefinition } from "@repo/domain/form";
import { FormVersionStatus } from "@repo/graphql";

import { authWorld } from "@/test/msw/auth-handlers";
import {
  type FormDesignWorld,
  type FormDesignWorldOptions,
  formDesignWorld,
} from "@/test/msw/form-design-handlers";
import {
  FORMS_ROUTE,
  SHOPPING_FORM_KEY,
  field,
  formFragment,
  formsModules,
  shoppingDefinition,
  versionFragment,
} from "@/test/msw/form-fixtures";
import type { FormRuntimeWorldOptions } from "@/test/msw/form-runtime-handlers";
import { formRuntimeWorld } from "@/test/msw/form-runtime-handlers";
import { server } from "@/test/msw/server";
import { renderApp } from "@/test/render";
import { resetTestState } from "@/test/reset-test-state";

/**
 * 表單管理頁測試的共用場景:root(持 `system.forms.*`)、一張共用表單「購物單」,
 * 已發布 v1 + 一份以 v1 為基底的草稿(修訂 1)。
 */
export const FORMS_ALL = ["system.forms.*"];

export const defaultDesignOptions = (): FormDesignWorldOptions => ({
  forms: [formFragment()],
  versions: {
    [SHOPPING_FORM_KEY]: [
      versionFragment(shoppingDefinition(), { baseVersion: 1 }),
      versionFragment(shoppingDefinition(), {
        id: `ver-${SHOPPING_FORM_KEY}-1`,
        version: 1,
        status: FormVersionStatus.Published,
        changelog: "第一版",
        publishedAt: "2026-09-20T08:00:00.000Z",
      }),
    ],
  },
});

/**
 * 只有一個「品項」欄的小草稿:只操作元件面板 / 屬性面板的測試用它,畫布越小每一步重繪越快
 * (全套並行時 CPU 被搶,整張購物單的畫布會把單一測試的 15 秒吃光;TEST-08)。
 */
export const smallDraft = (): FormDefinition => ({
  fields: [field("item", "品項", "text")],
  layout: {
    sections: [
      {
        key: "basic",
        title: "採購內容",
        rows: [{ cols: [{ fieldKey: "item", span: 12 }] }],
      },
    ],
  },
  summaryMap: { title: "item" },
  prefills: [],
});

/** 草稿換成小草稿(已發布 v1 照舊是整張購物單)。 */
export const smallDesignOptions = (): FormDesignWorldOptions => {
  const options = defaultDesignOptions();
  return {
    ...options,
    versions: {
      [SHOPPING_FORM_KEY]: [
        versionFragment(smallDraft(), { baseVersion: 1 }),
        ...(options.versions?.[SHOPPING_FORM_KEY] ?? []).slice(1),
      ],
    },
  };
};

export const renderFormsPage = (
  options: FormDesignWorldOptions = defaultDesignOptions(),
  permissions: readonly string[] = FORMS_ALL,
  /** 執行端的假 api(預覽與設計器裡的選項選擇器會打,例:類別選項 `fieldOptions`) */
  runtime: FormRuntimeWorldOptions = {},
  /** 起始網址的查詢字串(含 `?`;重新整理、帶參數打開用) */
  search = "",
  /**
   * 站在根組織(`me.currentOrg.tenantId = null`)。預設跟著表單夾具的視角:root 視角的表單沒有
   * 本租戶的啟用開關(`tenantEnabled === null`);有開關的夾具代表站在租戶。
   */
  isAtRoot = (options.forms ?? []).every((form) => form.tenantEnabled === null),
): ReturnType<typeof renderApp> & { world: FormDesignWorld } => {
  const world = formDesignWorld(options);
  server.use(
    ...authWorld({
      hasRefreshCookie: true,
      modules: formsModules(permissions),
      currentOrgTenantId: isAtRoot ? null : "org-tenant-a",
    }).handlers,
    ...world.handlers,
    // 預覽模式的帶入 / 選項會打執行端的查詢
    ...formRuntimeWorld(runtime).handlers,
  );
  return { ...renderApp({ path: `${FORMS_ROUTE}${search}` }), world };
};

/**
 * 等登入完、殼掛上(頂列 `<header>` 出現)。TEST-08「多段接力載入」的第一段:
 * CI 慢 runner 上「載入中… → 殼 → 頁面 → 清單 → 詳情」擠在同一個 5 秒裡偶發逾時(PR #324 的 CI),
 * 先單獨等這一段。頂列在桌機、平板、手機寬都有(側邊主選單與表單清單在平板寬會收起,不能拿來等)。
 */
export const findShell = (): Promise<HTMLElement> =>
  screen.findByRole("banner");

/** 等表單清單出現並回傳清單(先等殼,再等清單;只用在清單展開的寬度)。 */
export const findFormsList = async (): Promise<HTMLElement> => {
  await findShell();
  return screen.findByRole("list", { name: "表單清單" });
};

/**
 * 等設計器載完草稿(元件面板出現)並回傳元件面板。
 *
 * 從 render 到元件面板是一長串接力:登入(Refresh → Me → MyPreferences)→ 殼 → 懶載入的頁面 → 表單清單 →
 * 選中第一筆、詳情掛上 → 版本查詢 → 設計器。依 TEST-08「多段接力載入」分三段等,每一段各有 `findBy*` 的 5 秒,
 * 不讓整串擠在同一個 5 秒裡(CI 慢 runner 上偶發逾時的就是這一串)。
 */
export const findDesigner = async (): Promise<HTMLElement> => {
  // 第一段:登入完、殼掛上
  await findShell();
  // 第二段:選中表單的詳情掛上(表單名稱是 h1;代表頁面已從懶載入出來、清單已查完)
  await screen.findAllByRole("heading", { level: 1 });
  // 第三段:草稿版本查完、設計器的元件面板出現
  return screen.findByRole("region", { name: "元件" });
};

/**
 * 每個表單管理頁測試檔在頂層呼叫一次:`beforeAll` 先把頁面完整渲染一次(等到設計器)再歸零,
 * 第一個測試才不必付一次性的暖機成本(TEST-08)。
 *
 * 只 `await import("./FormsPage")` 不夠:模組雖已載好,`React.lazy`(`lazy-forms-page.ts`,Suspense 在
 * `ModuleRoute`)第一次渲染仍會 suspend(`import()` 每次都回一個新的 pending promise),React 19 再把
 * Suspense 從 fallback 換回內容節流 300ms(`FALLBACK_THROTTLE_MS`);殼、MUI、設計器(dnd-kit、表達式選擇器、
 * 檢查器)第一次渲染的 JIT 暖機也落在同一個測試,CI 上偶發超過 `findDesigner` 的 5 秒。lazy 元件解析過一次後,
 * 同一個測試檔(同一份模組登記)之後的渲染就不再 suspend。
 */
export const preloadFormsPage = (): void => {
  beforeAll(async () => {
    renderFormsPage();
    await findDesigner();
    resetTestState();
  });
};

type TestUser = ReturnType<typeof renderFormsPage>["user"];

/** 設計器畫布。 */
export const canvas = () => screen.getByRole("region", { name: "畫布" });

/** 點畫布上的欄位選它(屬性面板換成它)。 */
export const selectField = async (
  user: TestUser,
  label: string,
  key: string,
): Promise<void> => {
  await user.click(
    within(canvas()).getByRole("button", {
      name: `選取欄位「${label}」(${key})`,
    }),
  );
};

/** 從元件面板加一個欄位(`typeLabel` = 面板上的型別名,如「單選」);加完會選中它。 */
export const addField = async (
  user: TestUser,
  typeLabel: string,
): Promise<void> => {
  const palette = await findDesigner();
  await user.click(
    within(palette).getByRole("button", { name: `新增${typeLabel}欄位` }),
  );
  await screen.findByRole("textbox", { name: "顯示名稱" });
};

/** 打開 SelectField(以無障礙名稱找 combobox),回傳展開的選項文字。 */
export const openSelect = async (
  user: TestUser,
  name: string,
  scope: HTMLElement = document.body,
): Promise<string[]> => {
  await user.click(within(scope).getByRole("combobox", { name }));
  const listbox = await screen.findByRole("listbox");
  return within(listbox)
    .getAllByRole("option")
    .map((option) => option.textContent);
};

/** 在 SelectField 選一項。 */
export const pickOption = async (
  user: TestUser,
  name: string,
  option: string,
  scope: HTMLElement = document.body,
): Promise<void> => {
  await openSelect(user, name, scope);
  await user.click(screen.getByRole("option", { name: option }));
};
