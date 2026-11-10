# PWA64

Mobile-first **Commodore 64** Progressive Web App. Emulation core is
[vc64web / VirtualC64](https://github.com/vc64web/virtualc64web) (**GPL-3.0**),
self-hosted under `web/public/vc64/`. The TypeScript host mirrors the UX of
[ewoudj/videopac](https://github.com/ewoudj/videopac): start overlay, IndexedDB
firmware + software library, joystick port select, virtual stick, gamepad,
keyboard↔joystick toggle, orientation letterboxing, offline PWA shell.

**This repository does not ship Commodore KERNAL/BASIC/CHARGEN/1541 ROMs.**
Supply your own dumps, or optionally install [MEGA65 Open ROMs](https://github.com/MEGA65/open-roms/tree/master/bin)
(LGPL replacements — clearly labeled, not originals). Open ROMs do **not** include
a 1541 ROM; for disks, upload a 1541 DOS ROM (16 or 32 KiB) in the always-visible **ROMs** manager.

## Run

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173/. Use the **ROMs** manager to upload or switch KERNAL /
BASIC / CHARGEN / 1541 (or tap **Install MEGA65 Open ROMs**), add software with the
**Software** picker (+), then **Start**. Esc opens the host menu (no hamburger overlay).

### Software by type

| Extension | On Start | Notes |
|-----------|----------|--------|
| `.prg` / `.bin` | Native VirtualC64 load + run | Immediate |
| `.t64` / `.tap` | Native tape insert | Auto-confirm insert / play when possible |
| `.d64` / `.g64` | Real 1541 mount + `LOAD "*",8,1` + `RUN` | ROMs → 1541 in IndexedDB (optional for .d64 flashload) |
| `.crt` | Cartridge attach | Supported by core |

### Open ROMs mapping

Fetched from `raw.githubusercontent.com/MEGA65/open-roms/master/bin/`:

| Slot    | File                   | Size  |
|---------|------------------------|-------|
| KERNAL  | `kernal_generic.rom`   | 8192  |
| BASIC   | `basic_generic.rom`    | 8192  |
| CHARGEN | `chargen_openroms.rom` | 4096  |

Offline after first install (stored in IndexedDB). Requires network only for the optional install fetch.

## Architecture

```
web/public/vc64/   Self-hosted vc64web **legacy** runtime (WASM + UI) — GPL-3.0
                   (no WebAssembly exnref requirement; broader mobile browsers)
web/src/emu/       Thin adapter (iframe + postMessage)
web/src/host/      IndexedDB, letterbox, input, touch, gamepad, PWA
```

## Deferred (not v1)

- Full on-screen C64 keyboard (vc64web can show one; host keeps Videopac chrome)
- VIC-20 / C128 (possible later via VICE / EmulatorJS — not chips)
- WebRTC multiplayer

## License

- Entire distributed app (host + VirtualC64 runtime): **GPL-3.0** — see `LICENSE`
- Vendored runtime attribution: `web/public/vc64/SOURCE.md`, `NOTICE`
- Open ROMs (optional runtime fetch): LGPL — not redistributed in this repo
