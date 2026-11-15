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

`index.html`, `vc64.js`, and `vc64.wasm` are the published browser build (so
the app runs without a local Emscripten rebuild). Source for that build lives
in this tree (`shell.html`, `js/`, `Emulator/`, `mainsdl.cpp`, …). Rebuild with
Emscripten + CMake when changing the C++ core (see `CMakeLists.txt`).

## Run

```bash
./start.sh
# or: python3 -m http.server 8080
```

Open **http://localhost:8080/**

## ROMs

This repository ships **MEGA65 Open ROMs** under `roms/` (LGPL replacements —
not original Commodore dumps). The upstream UI can also install Open ROMs from
the settings dialog. For disks that need a real 1541 DOS ROM, supply your own
dump via the SYSTEM ROMS dialog (never commit Commodore ROM dumps).

## License

GNU General Public License v3.0 — see `LICENSE` and `NOTICE`.
VirtualC64 is Copyright (c) Dirk W. Hoffmann and contributors.
vc64web is Copyright (c) the vc64web authors.
