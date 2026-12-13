/**
 * Homepage cloud-shelf icon for ewoud.software.
 * Copies pwa64_dark.svg into a transparent shelf-sized SVG (no baked black plate —
 * the cloud buttons already paint a black key behind the icon).
 *
 * Usage: node scripts/generate-homepage-icon.mjs [outdir]
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const srcPath = join(root, "public", "img", "pwa64_dark.svg");
const outArg = process.argv[2];
const outFile = outArg
  ? join(outArg, "pwa64.svg")
  : join(root, "public", "img", "pwa64-homepage.svg");

mkdirSync(dirname(outFile), { recursive: true });

let svg = readFileSync(srcPath, "utf8");
// Inkscape pagecolor is metadata only; ensure no full-bleed black fill sneaks in.
svg = svg.replace(/\bpagecolor="#000000"/i, 'pagecolor="none"');
if (!/<title[\s>]/i.test(svg)) {
  svg = svg.replace(/<svg\b([^>]*)>/i, '<svg$1>\n  <title>PWA64</title>');
}

writeFileSync(outFile, svg);
// Also keep a plain copy next to the source for local preview.
if (!outArg) {
  copyFileSync(outFile, join(root, "public", "img", "pwa64-homepage.svg"));
}
console.log("wrote", outFile);
