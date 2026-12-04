/**
 * 底座的上傳用途 key(api `storage/upload-purpose-registry.ts` 的 `BaseUploadPurpose`)。
 * GraphQL 的 `purpose` 是字串:專案登記的用途(`apps/api/src/project/upload-purposes.ts`)
 * 由專案程式自己寫 key,不加在這裡。
 */
export const UploadPurpose = {
  OrgLogo: "ORG_LOGO",
  DemoCover: "DEMO_COVER",
  DemoAttachment: "DEMO_ATTACHMENT",
  FormAttachment: "FORM_ATTACHMENT",
} as const;
