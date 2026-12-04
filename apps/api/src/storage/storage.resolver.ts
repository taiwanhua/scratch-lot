import { Args, Mutation, Resolver } from "@nestjs/graphql";

import { authError } from "../auth/auth-error";
import { CurrentOperator } from "../auth/decorators";
import type { OperatorContext } from "../database/operator-context";
import { canCreateInFormModule } from "../forms/form-create-access";
import {
  type PermissionResolution,
  PermissionResolver,
  holdsPermission,
} from "../permission/permission-resolver";
import {
  CreateUploadUrlInput,
  UploadUrlPayload,
} from "./models/upload-url.model";
import { storageError } from "./storage-error";
import { StorageService } from "./storage.service";
import { UploadPurpose, uploadPurposeOf } from "./upload-rules";

/**
 * 表單附件誰能上傳:模組是執行期的,掃操作者的模組找任一表單模組(`engine = form`)的新增資格
 * (依表單分開新增權限的模組看任一張表單的 `create-<formKey>`,同一份判準)或 `edit`。
 */
function isFormModuleWriter(resolution: PermissionResolution): boolean {
  return resolution.modules.some(
    (module) =>
      module.engine === "form" &&
      (canCreateInFormModule(resolution, module) ||
        holdsPermission(resolution, `${module.key}.edit`)),
  );
}

/** 底座用途登記表達不了的「誰能上傳」(依賴 forms 的判準,放在登記檔會循環依賴)。 */
const BASE_UPLOAD_CHECKS: Readonly<
  Record<string, (resolution: PermissionResolution) => boolean>
> = {
  [UploadPurpose.FORM_ATTACHMENT]: isFormModuleWriter,
};

/** 簽名上傳網址(ADR-0010);檔案直傳 GCS 不經過 API。 */
@Resolver()
export class StorageResolver {
  constructor(
    private readonly storage: StorageService,
    private readonly permissions: PermissionResolver,
  ) {}

  @Mutation(() => UploadUrlPayload)
  async createUploadUrl(
    @Args("input") input: CreateUploadUrlInput,
    @CurrentOperator() operator: OperatorContext,
  ): Promise<UploadUrlPayload> {
    await this.requirePurposePermission(input.purpose, operator);
    return this.storage.createUploadUrl(input);
  }

  /**
   * 每個用途「誰可以要一張上傳票」(ADR-0010:簽發前先驗操作者權限),依用途登記的
   * `permissions`(多選一,判斷語意同 PermissionGuard:含同層 wildcard,ADR-0004)與 `canUpload`;
   * 兩者都沒登記 = 登入即可。`@RequirePermission` 是單一 key 的守門,這裡自己查有效權限集合。
   */
  private async requirePurposePermission(
    purpose: string,
    operator: OperatorContext,
  ): Promise<void> {
    if (!operator.actorId) {
      // 防呆:全域 guard 已擋掉未登入,這裡只是讓型別與 PermissionGuard 一致
      throw authError("UNAUTHENTICATED", "Upload requires a login");
    }
    const rule = uploadPurposeOf(purpose);
    if (rule === undefined) {
      throw storageError(
        "UPLOAD_REJECTED",
        `Unknown upload purpose: ${purpose}`,
      );
    }
    const canUpload = rule.canUpload ?? BASE_UPLOAD_CHECKS[rule.key];
    if (rule.permissions.length === 0 && canUpload === undefined) {
      return;
    }
    const resolution = await this.permissions.resolve(
      operator.actorId,
      operator.currentOrgId,
    );
    if (
      rule.permissions.some((key) => holdsPermission(resolution, key)) ||
      canUpload?.(resolution) === true
    ) {
      return;
    }
    throw authError(
      "FORBIDDEN",
      `Missing permission for upload purpose ${purpose}(${rule.permissions.join(" / ")})`,
    );
  }
}
