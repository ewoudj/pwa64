import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import type { Plugin } from "vite";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** App classic-script sources, load order matches the former static HTML. */
const APP_SCRIPT_ORDER = [
  "exnref-check.ts",
  "ringbuffer.ts",
  "browser.ts",
  "gamepad.ts",
  "ui.ts",
  "storage.ts",
  "resume.ts",
  "library_item.ts",
  "settings_search.ts",
  "keyboard.ts",
  "action_script.ts",
  "updater.ts",
  "virtualjoystick.ts",
  "boot.ts",
] as const;

const APP_SCRIPT_DEV_URL = "/@pwa64/app.js";
/** Prefer env so `build:embed` can serve under `/productions/pwa64/`. */
const viteBase = process.env.VITE_BASE || "/";
const normalizedBase = viteBase.endsWith("/") ? viteBase : `${viteBase}/`;
const APP_SCRIPT_PROD_PATH = `${normalizedBase}assets/pwa64-app.js`.replace(
  /([^:]\/)\/+/g,
  "$1",
);

function readAppSources(): string {
  return APP_SCRIPT_ORDER.map((name) => {
    const filePath = path.join(rootDir, "src/app", name);
    return `/* === ${name} === */\n${fs.readFileSync(filePath, "utf8")}\n`;
  }).join("\n");
}

function transpileAppBundle(): string {
  // Transform only — no bundle/IIFE wrap — so top-level var/function stay
  // classic globals when this file is loaded via a non-module <script> tag.
  const result = esbuild.transformSync(readAppSources(), {
    loader: "ts",
    target: "es2022",
    tsconfigRaw: {
      compilerOptions: {
        // Keep typecheck strict in `tsc`, but do not emit "use strict" here:
        // the classic app bundle assigns many undeclared browser globals
        // (`wasm_*`, steamos_settings_focus, …). Strict mode aborts the script
        // mid-file so boot.ts never runs and the page sticks on the boot UI.
        strict: true,
        alwaysStrict: false,
        target: "ES2022",
        useDefineForClassFields: false,
      },
    },
    sourcemap: "inline",
    sourcefile: "pwa64-app.ts",
  });
  return result.code.replace(/^\s*export\s*\{\s*\};?\s*$/gm, "");
}

function injectAppScript(html: string, scriptSrc: string): string {
  const tag = `<script src="${scriptSrc}"></script>`;
  if (html.includes(APP_SCRIPT_DEV_URL) || html.includes(APP_SCRIPT_PROD_PATH)) {
    return html
      .replaceAll(`<script src="${APP_SCRIPT_DEV_URL}"></script>`, tag)
      .replaceAll(`<script src="${APP_SCRIPT_PROD_PATH}"></script>`, tag);
  }
  // Must run after jquery (head) and body DOM, and before vc64.js defines/starts
  // the WASM runtime. Do NOT inject before the first type=module script: Vite's
  // post-transform HTML already has /@vite/client at the top of <head>, which
  // would put the classic app bundle ahead of jquery and abort boot.
  // Match src="/vc64.js" / src='vc64.js' (no reliance on whitespace before the name).
  if (/<script\b[^>]*vc64\.js[^>]*>/i.test(html)) {
    return html.replace(/(<script\b[^>]*vc64\.js[^>]*>)/i, `${tag}\n    $1`);
  }
  return html.replace(/<\/body>/i, `    ${tag}\n  </body>`);
}

function pwa64AppPlugin(): Plugin {
  let bundle = "";

  const rebuild = () => {
    bundle = transpileAppBundle();
  };

  return {
    name: "pwa64-classic-app-bundle",
    buildStart() {
      rebuild();
      for (const name of APP_SCRIPT_ORDER) {
        this.addWatchFile(path.join(rootDir, "src/app", name));
      }
    },
    configureServer(server) {
      rebuild();
      server.watcher.on("change", (file) => {
        if (file.includes(`${path.sep}src${path.sep}app${path.sep}`)) {
          rebuild();
          server.ws.send({ type: "full-reload" });
        }
      });
      server.middlewares.use((req, res, next) => {
        const url = (req as { url?: string }).url;
        if (url === APP_SCRIPT_DEV_URL || url?.startsWith(`${APP_SCRIPT_DEV_URL}?`)) {
          try {
            rebuild();
            res.setHeader("Content-Type", "application/javascript; charset=utf-8");
            res.end(bundle);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            res.statusCode = 500;
            res.end(`console.error(${JSON.stringify(message)});`);
          }
          return;
        }
        next();
      });
    },
    generateBundle() {
      rebuild();
      this.emitFile({
        type: "asset",
        fileName: "assets/pwa64-app.js",
        source: bundle,
      });
    },
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        return injectAppScript(html, ctx.server ? APP_SCRIPT_DEV_URL : APP_SCRIPT_PROD_PATH);
      },
    },
  };
}

export default defineConfig({
  // Homepage embed: VITE_BASE=/productions/pwa64/ npm run build
  // Standalone (default): npm run build → served from /
  base: normalizedBase,
  plugins: [pwa64AppPlugin()],
  publicDir: "public",
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    assetsDir: "assets",
    target: "es2022",
  },
});
