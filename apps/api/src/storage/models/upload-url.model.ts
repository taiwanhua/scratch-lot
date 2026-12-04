import {
  Field,
  GraphQLISODateTime,
  ID,
  InputType,
  Int,
  ObjectType,
} from "@nestjs/graphql";

import { UPLOAD_PURPOSES, type UploadRule } from "../upload-rules";

/**
 * 把「依 purpose 而定」的規則寫成一行欄位說明(檔型與大小上限都依用途)。
 * 規則相同的用途併成一組,說明才不會把同一份白名單抄三遍;文字由登記導出,不另寫死。
 */
function describeByPurpose(describe: (rule: UploadRule) => string): string {
  const groups = new Map<string, string[]>();
  for (const purpose of UPLOAD_PURPOSES.values()) {
    const text = describe(purpose);
    groups.set(text, [...(groups.get(text) ?? []), purpose.key]);
  }
  return [...groups]
    .map(([text, purposes]) => `${purposes.join(" / ")} ${text}`)
    .join(";");
}

@InputType()
export class CreateUploadUrlInput {
  /**
   * 上傳用途 key(底座 + 專案登記,`storage/upload-rules.ts` 合成):決定 bucket、路徑前綴、
   * 檔型、大小上限、效期與所需權限;沒登記的回 `UPLOAD_REJECTED`。
   */
  @Field(() => String, {
    description: `上傳用途(ADR-0010;已登記:${[...UPLOAD_PURPOSES.keys()].join(" / ")}):決定 bucket、路徑前綴、檔型、大小上限、效期與所需權限`,
  })
  purpose!: string;

  /** 允許的檔型依 purpose 而定(不合回 `UPLOAD_REJECTED`);白名單正本是用途登記。 */
  @Field(() => String, {
    description: `允許的檔型依 purpose:${describeByPurpose((rule) => Object.keys(rule.extensions).join(" / "))}`,
  })
  contentType!: string;

  /** 檔案大小(bytes),上限依 purpose(超過回 `UPLOAD_REJECTED`)。 */
  @Field(() => Int, {
    description: `檔案大小(bytes),上限依 purpose:${describeByPurpose((rule) => String(rule.maxBytes))}`,
  })
  size!: number;
}

/** 上傳票:瀏覽器以 `uploadUrl` 直傳 GCS(PUT,Content-Type 要與申報的一致),再把 `objectPath` 交回 API。 */
@ObjectType()
export class UploadUrlPayload {
  @Field(() => String)
  uploadUrl!: string;

  @Field(() => ID)
  objectPath!: string;

  @Field(() => GraphQLISODateTime)
  expiresAt!: Date;
}
