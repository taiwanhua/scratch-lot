/**
 * `import-dealers` 指令入口(`pnpm --filter @repo/db-migrator import-dealers …`;用法見 `command.ts`)。
 * 以 tsx 直跑;密碼在終端機輸入(不回顯)。
 */
import { runImportDealersEntry } from "./command";

await runImportDealersEntry(process.argv.slice(2));
