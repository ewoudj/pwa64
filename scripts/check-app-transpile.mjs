import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appDir = path.join(root, "src/app");
const files = fs.readdirSync(appDir).filter((f) => f.endsWith(".ts")).sort();
const source = files
  .map((f) => `/* === ${f} === */\n${fs.readFileSync(path.join(appDir, f), "utf8")}\n`)
  .join("\n");

esbuild.transformSync(source, {
  loader: "ts",
  target: "es2022",
  tsconfigRaw: {
    compilerOptions: {
      strict: true,
      alwaysStrict: false,
      target: "ES2022",
      useDefineForClassFields: false,
    },
  },
});
console.log(`ok: transpiled ${files.length} app scripts under strict TS settings`);
