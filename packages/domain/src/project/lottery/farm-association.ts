/**
 * 農會(客戶回饋 2026-12;正本 `docs/modules/project/dealers.md`「農會」):文字欄位的長度上限(api 檢查與 admin
 * 欄位下的格式要求共用)。名稱、地址、電話、備註都選填;電話只能數字(同批售客戶)。
 */
export const FARM_ASSOCIATION_TEXT_LIMITS = {
  name: 30,
  address: 60,
  phone: 15,
  note: 1000,
} as const;
