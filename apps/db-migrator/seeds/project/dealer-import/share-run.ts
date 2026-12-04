/**
 * `share-dealers` 指令入口(用法見 `share-command.ts`)。以 tsx 直跑;密碼在終端機輸入(不回顯)。
 */
import { runDealerShareEntry } from "./share-command";

await runDealerShareEntry("share", process.argv.slice(2));
