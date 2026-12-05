/**
 * data:把模組的 `route: null` 改成沒有這個欄位(與 seed 建的模組同形)。
 *
 * 專案 migration 先建模組時,權限容器寫了 `route: null`(`20261126120000_data_wholesale-role-grants.js` 的
 * `dealers.wholesale-customers`、`20261203120000_data_farm-association-role-grants.js` 的
 * `dealers.farm-associations`)。seed 沒有路由的模組不寫這個欄位;底座組完整網址時曾把 `null` 當成一段,
 * 詳情頁網址多出空段而被擋成無權限(底座已修成只認非空字串)。這裡把資料也清成一致,
 * 之後讀 `route` 的程式不必再分 `null` 與沒有欄位。
 *
 * 只動 `route` 恰好是 `null` 的模組;有值的、沒有欄位的都不動。冪等,`down` 不做事(`null` 與沒有欄位同義)。
 */

export const up = async (db) => {
  await db
    .collection("modules")
    .updateMany({ route: { $type: "null" } }, { $unset: { route: "" } });
};

export const down = async () => {};
