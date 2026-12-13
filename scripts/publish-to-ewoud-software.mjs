/**
 * One-shot / CI helper: copy the embed build into an ewoud.software checkout.
 *
 * Env:
 *   SITE_REPO   Absolute path to ewoud.software clone (required)
 *   EMBED_DIST  Path to Vite dist (default: <pwa64>/dist)
 *
 * Does not commit or push — the caller (local script or Actions) owns git.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const siteRepo = process.env.SITE_REPO;
const embedDist = process.env.EMBED_DIST || join(root, "dist");

if (!siteRepo) {
  console.error("SITE_REPO is required (path to ewoud.software checkout)");
  process.exit(1);
}
if (!existsSync(embedDist)) {
  console.error("embed dist missing:", embedDist, "— run npm run build:embed first");
  process.exit(1);
}

const dest = join(siteRepo, "productions", "pwa64");
const iconsDir = join(siteRepo, "icons");

rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });
cpSync(embedDist, dest, { recursive: true });

// Never ship local dumps that might have landed in dist by mistake.
for (const name of ["commodore", "c64_roms", "kernal.bin", "basic.bin"]) {
  const p = join(dest, name);
  if (existsSync(p)) rmSync(p, { recursive: true, force: true });
}

mkdirSync(iconsDir, { recursive: true });
const iconGen = spawnSync(
  process.execPath,
  [join(root, "scripts", "generate-homepage-icon.mjs"), iconsDir],
  { stdio: "inherit" },
);
if (iconGen.status !== 0) process.exit(iconGen.status ?? 1);

// Patch the hashed clouds shelf bundle so the tile appears (same approach as Videopac).
const cloudsDir = join(siteRepo, "scripts");
const cloudsFiles = existsSync(cloudsDir)
  ? readdirSync(cloudsDir).filter((f) => /^clouds\.[a-f0-9]+\.js$/.test(f))
  : [];
if (cloudsFiles.length !== 1) {
  console.error("expected exactly one scripts/clouds.*.js, found:", cloudsFiles);
  process.exit(1);
}
const cloudsPath = join(cloudsDir, cloudsFiles[0]);
let clouds = readFileSync(cloudsPath, "utf8");
const needle =
  '{url:"productions/videopac/",icon:"icons/videopac.svg"}';
const insert =
  '{url:"productions/videopac/",icon:"icons/videopac.svg"},{url:"productions/pwa64/",icon:"icons/pwa64.svg"}';
if (clouds.includes('{url:"productions/pwa64/",icon:"icons/pwa64.svg"}')) {
  console.log("clouds shelf already lists PWA64");
} else if (!clouds.includes(needle)) {
  console.error("could not find Videopac shelf entry to extend in", cloudsPath);
  process.exit(1);
} else {
  clouds = clouds.replace(needle, insert);
  writeFileSync(cloudsPath, clouds);
  console.log("patched", cloudsPath);
}

console.log("published embed to", dest);
