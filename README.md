# PWA64

Mobile-first **Commodore 64** Progressive Web App. Emulation core is [floooh/chips](https://github.com/floooh/chips) (`systems/c64.h`, **zlib**), compiled to WebAssembly. The TypeScript host mirrors the UX of [ewoudj/videopac](https://github.com/ewoudj/videopac): start overlay, IndexedDB firmware + software library, joystick port select, virtual stick, gamepad, orientation letterboxing, offline PWA shell.

**This repository does not ship Commodore KERNAL/BASIC/CHARGEN ROMs.** Supply your own dumps, or optionally install [MEGA65 Open ROMs](https://github.com/MEGA65/open-roms/tree/master/bin) (LGPL replacements — clearly labeled, not originals).

## Run

```bash
# one-time: build WASM (needs Emscripten SDK on PATH, or ~/emsdk)
./scripts/build-wasm.sh

cd web
npm install
npm run dev
```

Open the Vite URL. Upload KERNAL (8 KiB) + BASIC (8 KiB) + CHARGEN (4 KiB), or tap **Install MEGA65 Open ROMs**, add software, then **Start**.

### Software by type

| Extension | On Start / switch | Notes |
|-----------|-------------------|--------|
| `.prg` / `.bin` | `c64_quickload` + BASIC `RUN` | Immediate run |
| `.tap` | `c64_insert_tape` | Mount only — no Play / auto-LOAD |
| `.t64` | Converted to TAP v1, then insert | chips c1530 only accepts pulse TAP |
| `.d64` | Mount (host retain) + extract first closed PRG (`*`) + quickload + `RUN` | Simulates `LOAD "*",8,1` / `RUN`. Real IEC needs working chips c1541 (still a stub) + 1541 ROMs (not in Open ROMs). |

MEGA65 Open ROMs / firmware flow is unchanged.

### Open ROMs mapping

Fetched from `raw.githubusercontent.com/MEGA65/open-roms/master/bin/`:

| Slot    | File                   | Size  |
|---------|------------------------|-------|
| KERNAL  | `kernal_generic.rom`   | 8192  |
| BASIC   | `basic_generic.rom`    | 8192  |
| CHARGEN | `chargen_openroms.rom` | 4096  |

Matched generic pair per upstream guidance. Offline after first install (stored in IndexedDB). Requires network only for the optional install fetch.

## Architecture

```
native/c64_wasm.c   Emscripten glue around chips c64.h
vendor/chips/       floooh/chips (zlib) vendored headers
web/src/emu/        WASM loader + machine facade
web/src/host/       IndexedDB, canvas, audio, input, touch, gamepad, PWA
web/public/c64.*    Built WASM + JS (regenerate via scripts/build-wasm.sh)
```

## Deferred (not v1)

- True IEC 1541 (`c1541_insert_disc` + VIA/GCR; upstream still FIXME) and 1541 ROM upload
- Multi-file disk games that need device 8 after the first PRG
- Datasette Play UI / motor-auto-play for manual `LOAD`
- `.crt` cartridges
- Full on-screen C64 keyboard
- VIC-20 / C128 modes
- WebRTC multiplayer

## License

- Host / glue: MIT (see `LICENSE`)
- `vendor/chips`: zlib/libpng (see `vendor/chips/LICENSE`)
- Open ROMs (optional runtime fetch): LGPL — not redistributed in this repo
