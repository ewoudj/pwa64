# PWA64

Commodore 64 Progressive Web App. **PWA64** is a clear fork of
[vc64web / virtualc64web](https://github.com/vc64web/virtualc64web)
(VirtualC64 WASM web port, **GPL-3.0**). Upstream UI is kept initially and will
be transformed progressively.

## Upstream

| | |
|---|---|
| Source fork | https://github.com/vc64web/virtualc64web |
| Upstream tip at reset | `68b837ac2260d69d8137aff143fa131f0597002a` |
| Matching published WASM | https://github.com/vc64web/vc64web.github.io @ `469b63818d1a8f4d654fd3985b82aeb4e03fabba` |
| Native VirtualC64 | https://github.com/dirkwhoffmann/VirtualC64 |

`public/vc64.js` and `public/vc64.wasm` are the published browser build (so the
app runs without a local Emscripten rebuild). Host UI sources live under
`src/app/` (TypeScript) and are served by **Vite**. C++ / Emscripten sources
remain in this tree (`shell.html`, `Emulator/`, `mainsdl.cpp`, …). Rebuild the
core with Emscripten + CMake when changing WASM (see `CMakeLists.txt`).

## Run

```bash
npm install
npm run dev
# or: ./start.sh
```

Open **http://127.0.0.1:5173/**

Other scripts:

```bash
npm run typecheck   # strict tsc + app transpile check
npm run lint        # eslint (typescript-eslint)
npm run build       # typecheck + production Vite build → dist/
npm run build:embed # production build with base /productions/pwa64/
npm run preview     # serve dist/ (http://127.0.0.1:4173/)
```

## Site embed (ewoud.software)

Built embed is published under `https://ewoud.software/productions/pwa64/`.
The homepage cloud shelf opens that path via `icons/pwa64.svg`.

Auto-publish: `.github/workflows/publish-ewoud-software.yml` runs on push to
`main`. It builds the embed, updates `ewoudj/ewoud.software` (`productions/pwa64/`,
shelf icon, clouds tile), and pushes `master` so Azure Static Web Apps deploys.

**Required GitHub Actions secret on this repo:** `EWOUD_SOFTWARE_DEPLOY_TOKEN` —
a fine-grained (or classic) personal access token with **Contents: Read and write**
on private repo `ewoudj/ewoud.software`. Without it the workflow fails loudly;
a one-shot local publish still works:

```bash
npm run build:embed
SITE_REPO=/path/to/ewoud.software node scripts/publish-to-ewoud-software.mjs
# then commit + push master in the site repo
```

## Layout

| Path | Role |
|------|------|
| `src/app/*.ts` | Host UI (classic global scripts, bundled by Vite) |
| `src/main.ts` | Vite module entry |
| `public/vc64.{js,wasm}` | Emscripten assets (not rewritten to TS) |
| `public/js/vendor/` | jQuery, Bootstrap, JSZip, … |
| `public/sw.js` | Service worker (cache name bumped with UI changes) |
| `public/gamepad/sdl-layouts.json.gz` | Compressed SDL_GameControllerDB unique layouts (lazy-fetched) |

Gamepad Start / stick / fire for non-standard pads use a lazy fetch of the
mirrored SDL_GameControllerDB (zlib). Matched layouts are kept in
`localStorage` (`gamepad_sdl_cfg_v3`); the DB blob may also be cached
(`gamepad_sdl_db_v1`). Rebuild the mirror with
`node scripts/build-gamepad-db.mjs`.

## ROMs

This repository ships **MEGA65 Open ROMs** under `public/roms/` (LGPL replacements —
not original Commodore dumps). The upstream UI can also install Open ROMs from
the settings dialog. For disks that need a real 1541 DOS ROM, supply your own
dump via the SYSTEM ROMs dialog (never commit Commodore ROM dumps).

## License

GNU General Public License v3.0 — see `LICENSE` and `NOTICE`.
VirtualC64 is Copyright (c) Dirk W. Hoffmann and contributors.
vc64web is Copyright (c) the vc64web authors.
SDL_GameControllerDB data is zlib-licensed — see `NOTICE`.
