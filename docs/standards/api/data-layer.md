# 資料層(DATA)

現況說明見 `docs/concepts/data-layer-and-isolation.md`;交易相關的規則另見 `transactions.md`(TX)。

## DATA-01 Mongoose 連線與 model 只在資料層取用

`InjectConnection`、`InjectModel`、`MongooseModule`、`getModelToken`、`getConnectionToken` 只能出現在 `src/database/**`、`src/project/database/**`(與 `app.module.ts`)。功能模組(`orgs/`、`forms/`、`project/<模組>/` 等)一律注入資料登記導出的出口:repository、專屬 store(例:`SerialCountersStore`、`TenantPurgeStore`)或 `TransactionService`。

```ts
✅ // orgs/demo-tenant-purge.service.ts
   constructor(private readonly store: TenantPurgeStore) {}
❌ // orgs/demo-tenant-purge.service.ts
   constructor(@InjectConnection() private readonly connection: Connection) {}
```

- 需要原生 collection(繞過 BaseRepository 的語意,如原子 `$inc`、整租戶硬刪)時,在 `database/` 寫一個只做那件事的 store,由 `database.module.ts` 提供與匯出;判斷能不能做、交易、審計留在功能模組。store 的每個讀寫自帶交易 session(TX-02)。
- 由 ESLint `no-restricted-imports` 擋下(`apps/api/eslint.config.mjs`),對注入的 Model 直接查詢另由 `@repo/no-raw-model-query` 擋(ADR-0005)。測試檔不在範圍內。

正本:`apps/api/eslint.config.mjs`、`apps/api/src/database/database.module.ts`、`apps/api/src/database/tenant-purge.store.ts`

## DATA-02 hydrated document 的子文件不可用物件展開複製

repository 讀出的是 hydrated document;schema 裡的**子文件**(`type: { … }` 單一巢狀、`new Schema(…)`、`[{ … }]` / `[SubSchema]` 子文件陣列的元素)是 Mongoose 的子文件物件,欄位值存在內部的 `_doc`、靠原型上的 getter 讀。物件展開(`{ ...doc.sub }`)只複製自有屬性,拿到的是 `$__parent`、`$__`、`$isNew`、`_doc`,**真正的欄位全丟**,型別上卻看不出來:回給 GraphQL 的 non-null 欄位變成 `null`、寫回資料庫的值變成空殼。要複製或改寫子文件時改用下列任一種:

- **逐欄組**(首選,形狀與 GraphQL model 對齊):`{ computerSales: record.declared.computerSales, … }`
- **`toObject()`**:先轉成純物件再展開
- **`.lean()` 的結果**:讀出來就是純物件,可以展開(底座只在 BaseRepository 內部使用)

```ts
✅ declared: { computerSales: record.declared.computerSales, sportsBalance: record.declared.sportsBalance }
✅ rows: record.lines.map((line) => ({ count: line.count, amount: line.amount }))
❌ declared: { ...record.declared, customerAdvances: [] }   // 只剩 $__parent、_doc…
❌ first: { ...record.lines[0] }
```

- 不受影響:Mixed 欄位(`Schema.Types.Mixed`,讀出來就是純物件)、巢狀純物件路徑(`{ a: String }` 沒有 `type`)、`.lean()` / `toObject()` 結果與其他純物件。陣列展開(`[...doc.lines]`)元素仍是完整子文件,不在禁止之列。整份 document 的展開(`{ ...doc }`)同樣只拿到內部屬性,一樣不可用。
- 由 `apps/api/src/database/subdocument-spread.test.ts` 擋下:子文件欄位清單從資料層組裝的全部 model(底座與專案登記)推得,掃 api 正式程式碼的物件展開,展開對象是 `x.<子文件欄位>` 或其陣列元素、且取值鏈起點型別是 Mongoose `Document` 就紅。展開「拿到子文件的變數」(`rows.map((row) => ({ ...row }))`)或參數型別寫成 schema class 時看不出來,review 時照本條檢查。

正本:`apps/api/src/database/subdocument-spread.test.ts`、`apps/api/src/database/base.repository.ts`
