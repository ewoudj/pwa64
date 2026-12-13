#!/usr/bin/env node
/**
 * Build public/gamepad/sdl-layouts.json.gz from SDL_GameControllerDB.
 *
 * Unique binding layouts + platform|vendor|product → layout index.
 * Source is zlib-licensed; preserve attribution in NOTICE / README.
 *
 * Usage: node scripts/build-gamepad-db.mjs
 */
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'gamepad');
const DB_URL =
  'https://raw.githubusercontent.com/mdqinc/SDL_GameControllerDB/master/gamecontrollerdb.txt';
const COMMIT_URL =
  'https://api.github.com/repos/mdqinc/SDL_GameControllerDB/commits/master';

function parseLine(line) {
  if (!line || line.startsWith('#')) return null;
  const parts = line.trim().split(',');
  if (parts.length < 3) return null;
  const guid = parts[0];
  if (guid.length !== 32) return null;
  const name = parts[1];
  const data = {};
  for (let i = 2; i < parts.length; i++) {
    const p = parts[i];
    if (!p || !p.includes(':')) continue;
    const colon = p.indexOf(':');
    data[p.slice(0, colon)] = p.slice(colon + 1);
  }
  const platform = data.platform || '';
  const vendor = (guid.slice(10, 12) + guid.slice(8, 10)).toLowerCase();
  const product = (guid.slice(18, 20) + guid.slice(16, 18)).toLowerCase();
  const binds = [];
  for (const [k, v] of Object.entries(data)) {
    if (k === 'platform') continue;
    binds.push(`${k}:${v}`);
  }
  binds.sort();
  return {
    guid: guid.toLowerCase(),
    name,
    platform,
    vendor,
    product,
    layout: binds.join(','),
  };
}

const commitRes = await fetch(COMMIT_URL, {
  headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'pwa64-build-gamepad-db' },
});
const commitJson = commitRes.ok ? await commitRes.json() : {};
const commit = String(commitJson.sha || 'unknown').slice(0, 12);

const text = await (await fetch(DB_URL)).text();
const layouts = [];
const layoutIndex = new Map();
const ids = {};
const guids = {};
let entries = 0;

for (const line of text.split('\n')) {
  const e = parseLine(line);
  if (!e) continue;
  entries++;
  let li = layoutIndex.get(e.layout);
  if (li === undefined) {
    li = layouts.length;
    layouts.push(e.layout);
    layoutIndex.set(e.layout, li);
  }
  const key = `${e.platform}|${e.vendor}|${e.product}`;
  if (!(key in ids)) ids[key] = li;
  guids[e.guid] = li;
}

const out = {
  v: 1,
  source: 'https://github.com/mdqinc/SDL_GameControllerDB',
  commit,
  licence: 'zlib',
  entries,
  layouts,
  ids,
  guids,
};

const raw = Buffer.from(JSON.stringify(out));
mkdirSync(OUT_DIR, { recursive: true });
const gzPath = join(OUT_DIR, 'sdl-layouts.json.gz');
await pipeline(Readable.from([raw]), createGzip({ level: 9 }), createWriteStream(gzPath));

const meta = {
  v: 1,
  commit,
  entries,
  layouts: layouts.length,
  ids: Object.keys(ids).length,
  guids: Object.keys(guids).length,
  jsonBytes: raw.length,
  gzipBytes: (await import('node:fs')).statSync(gzPath).size,
};
writeFileSync(join(OUT_DIR, 'sdl-layouts.meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(JSON.stringify(meta, null, 2));
