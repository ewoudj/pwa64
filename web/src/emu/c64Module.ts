/**
 * Typed loader for the Emscripten chips C64 WASM module.
 */

export type C64Native = {
  _pwa64_boot: (
    k: number,
    kl: number,
    b: number,
    bl: number,
    c: number,
    cl: number,
    enableTape: number,
  ) => number;
  _pwa64_reset: () => void;
  _pwa64_exec: (us: number) => number;
  _pwa64_mem_read: (addr: number) => number;
  _pwa64_key_down: (code: number) => void;
  _pwa64_key_up: (code: number) => void;
  _pwa64_set_joystick_type: (type: number) => void;
  _pwa64_joystick: (j1: number, j2: number) => void;
  _pwa64_quickload: (ptr: number, size: number) => number;
  _pwa64_basic_run: () => void;
  _pwa64_insert_tape: (ptr: number, size: number) => number;
  _pwa64_remove_tape: () => void;
  _pwa64_tape_inserted: () => number;
  _pwa64_tape_play: () => void;
  _pwa64_tape_stop: () => void;
  _pwa64_insert_disc: (ptr: number, size: number) => number;
  _pwa64_remove_disc: () => void;
  _pwa64_disc_inserted: () => number;
  _pwa64_fb_ptr: () => number;
  _pwa64_fb_width: () => number;
  _pwa64_fb_height: () => number;
  _pwa64_screen_x: () => number;
  _pwa64_screen_y: () => number;
  _pwa64_screen_w: () => number;
  _pwa64_screen_h: () => number;
  _pwa64_palette_ptr: () => number;
  _pwa64_audio_read: (ptr: number, max: number) => number;
  _pwa64_ready: () => number;
  _pwa64_malloc: (size: number) => number;
  _pwa64_free: (ptr: number) => void;
  _malloc: (size: number) => number;
  _free: (ptr: number) => void;
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  HEAPF32: Float32Array;
};

type Factory = (opts?: { locateFile?: (path: string) => string }) => Promise<C64Native>;

let modulePromise: Promise<C64Native> | null = null;

export function loadC64Module(): Promise<C64Native> {
  if (!modulePromise) {
    modulePromise = (async () => {
      // Served from Vite public/ as /c64.js + /c64.wasm
      const mod = (await (Function('return import("/c64.js")')() as Promise<{ default: Factory }>));
      return mod.default({
        locateFile: (path) => (path.endsWith('.wasm') ? '/c64.wasm' : `/${path}`),
      });
    })();
  }
  return modulePromise;
}

export function writeBytes(m: C64Native, data: Uint8Array): number {
  const ptr = m._malloc(data.byteLength);
  m.HEAPU8.set(data, ptr);
  return ptr;
}

export function freePtr(m: C64Native, ptr: number): void {
  if (ptr) m._free(ptr);
}
