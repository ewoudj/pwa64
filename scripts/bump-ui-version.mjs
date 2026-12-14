/**
 * Bump the public UI version stamp (UTC calendar day + per-day build).
 *
 * Writes:
 *   scripts/ui-build-day.json
 *   public/release.json
 *   public/sw.js + public/sw_template.js  (ui_version / released_at / notes consts)
 *
 * Usage:
 *   node scripts/bump-ui-version.mjs
 *   node scripts/bump-ui-version.mjs --notes="Brief UK English notes."
 *   node scripts/bump-ui-version.mjs --dry-run
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const counterPath = join(root, "scripts", "ui-build-day.json");
const releasePath = join(root, "public", "release.json");
const swPaths = [
  join(root, "public", "sw.js"),
  join(root, "public", "sw_template.js"),
];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const notesArgIdx = args.findIndex((a) => a === "--notes" || a.startsWith("--notes="));
let notesFromCli = null;
if (notesArgIdx >= 0) {
  const raw = args[notesArgIdx];
  if (raw.startsWith("--notes=")) notesFromCli = raw.slice("--notes=".length);
  else notesFromCli = args[notesArgIdx + 1] ?? "";
}

function utcParts(d = new Date()) {
  const yy = String(d.getUTCFullYear()).slice(-2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()); // unpadded day-of-month
  const utcDay = d.toISOString().slice(0, 10);
  return { yy, mm, day, utcDay };
}

function nextLabelAndBuild() {
  const { yy, mm, day, utcDay } = utcParts();
  let build = 1;
  if (existsSync(counterPath)) {
    const prev = JSON.parse(readFileSync(counterPath, "utf8"));
    if (prev.utc_day === utcDay) build = Number(prev.build || 0) + 1;
  }
  const label = `v${yy}.${mm}.${day}.${build}`;
  return { label, build, utcDay };
}

function patchSw(source, label, releasedAt, notes) {
  let out = source;
  const uiRe =
    /const ui_version\s*=\s*'[^']*'\s*\+\s*url_root_path\.replace\("\/","_"\);/;
  if (!uiRe.test(out)) {
    throw new Error("could not find ui_version assignment in service worker");
  }
  out = out.replace(
    uiRe,
    `const ui_version = '${label}'+url_root_path.replace("/","_");`,
  );

  const releasedConst = `const ui_released_at = ${JSON.stringify(releasedAt)};`;
  const notesConst = `const ui_release_notes = ${JSON.stringify(notes)};`;

  // Match a full JS string assignment (notes often contain ';' — never use [^;]+).
  const strAssign = (name) =>
    new RegExp(String.raw`const ${name}\s*=\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')\s*;`);

  if (strAssign("ui_released_at").test(out)) {
    out = out.replace(strAssign("ui_released_at"), releasedConst);
  } else {
    out = out.replace(
      /const ui_version = [^;]+;/,
      (m) => `${m}\n${releasedConst}`,
    );
  }
  if (strAssign("ui_release_notes").test(out)) {
    out = out.replace(strAssign("ui_release_notes"), notesConst);
  } else if (/const ui_release_notes\s*=/.test(out)) {
    // Repair a prior broken bump that truncated at an embedded ';'.
    out = out.replace(
      /const ui_release_notes\s*=[\s\S]*?\n(?=const )/,
      `${notesConst}\n`,
    );
  } else {
    out = out.replace(strAssign("ui_released_at"), (m) => `${m}\n${notesConst}`);
  }

  // Version message should include release metadata for the Updates UI.
  out = out.replace(
    /client\.postMessage\(\{core:\s*core_version,\s*ui:\s*ui_version,\s*cache_name:\s*cache_name\}\);/,
    "client.postMessage({core: core_version, ui: ui_version, cache_name: cache_name, released_at: ui_released_at, notes: ui_release_notes});",
  );
  return out;
}

const { label, build, utcDay } = nextLabelAndBuild();
const releasedAt = new Date().toISOString().replace(/\.\d{3}Z$/, ".000Z");

let notes = notesFromCli;
if (notes == null) {
  if (existsSync(releasePath)) {
    try {
      notes = JSON.parse(readFileSync(releasePath, "utf8")).notes || "";
    } catch {
      notes = "";
    }
  } else {
    notes = "";
  }
}
notes = String(notes || "").trim();
if (!notes) {
  notes = `PWA64 ${label}.`;
}

const counter = { utc_day: utcDay, build };
const release = {
  ui_version: label,
  released_at: releasedAt,
  notes,
};

console.log(dryRun ? "[dry-run]" : "[bump]", label, releasedAt);

if (!dryRun) {
  writeFileSync(counterPath, `${JSON.stringify(counter, null, 2)}\n`);
  writeFileSync(releasePath, `${JSON.stringify(release, null, 2)}\n`);
  for (const swPath of swPaths) {
    const src = readFileSync(swPath, "utf8");
    writeFileSync(swPath, patchSw(src, label, releasedAt, notes));
  }
}

console.log(JSON.stringify({ ui_version: label, released_at: releasedAt, notes }, null, 2));
