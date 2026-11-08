/**
 * High-level C64 machine facade over the chips WASM exports.
 */

import {
  type C64Native,
  freePtr,
  loadC64Module,
  writeBytes,
} from './c64Module';
import {
  asTapImage,
  extractStarPrgFromD64,
  mediaKindFromFileName,
  type MediaKind,
} from './media';

/** chips c64_joystick_type_t */
export const JOY_TYPE = {
  NONE: 0,
  DIGITAL_1: 1,
  DIGITAL_2: 2,
  DIGITAL_12: 3,
} as const;

export const JOY = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  BTN: 1 << 4,
} as const;

export type FirmwareSet = {
  kernal: Uint8Array;
  basic: Uint8Array;
  chargen: Uint8Array;
  /** Enable c1530 datasette (TAP/T64 only). Off for PRG/D64. */
  enableTape?: boolean;
};

export class C64Machine {
  private m: C64Native | null = null;
  private audioScratch = 0;
  private audioScratchSize = 0;

  async init(): Promise<void> {
    this.m = await loadC64Module();
  }

  get native(): C64Native {
    if (!this.m) throw new Error('WASM module not loaded');
    return this.m;
  }

  boot(fw: FirmwareSet): void {
    const m = this.native;
    const k = writeBytes(m, fw.kernal);
    const b = writeBytes(m, fw.basic);
    const c = writeBytes(m, fw.chargen);
    try {
      const ok = m._pwa64_boot(
        k,
        fw.kernal.length,
        b,
        fw.basic.length,
        c,
        fw.chargen.length,
        fw.enableTape ? 1 : 0,
      );
      if (!ok) throw new Error('Firmware boot failed (check ROM sizes)');
    } finally {
      freePtr(m, k);
      freePtr(m, b);
      freePtr(m, c);
    }
  }

  reset(): void {
    this.native._pwa64_reset();
  }

  exec(us: number): void {
    this.native._pwa64_exec(us);
  }

  memRead(addr: number): number {
    return this.native._pwa64_mem_read(addr & 0xffff) & 0xff;
  }

  /**
   * Run the machine until BASIC prints READY. (screen PETSCII) or timeout.
   * Required before c64_basic_run keyboard-buffer injection.
   * Yields to the browser every chunk so a tight WASM poll cannot desync
   * requestAnimationFrame timestamps from performance.now().
   */
  async waitForBasicReady(maxUs = 3_000_000): Promise<boolean> {
    const ready = [0x12, 0x05, 0x01, 0x04, 0x19, 0x2e]; // READY.
    const step = 50_000;
    let used = 0;
    let sinceYield = 0;
    while (used < maxUs) {
      this.exec(step);
      used += step;
      sinceYield += step;
      // Scan first 1000 screen bytes ($0400) for READY.
      for (let base = 0x0400; base < 0x0400 + 1000 - ready.length; base++) {
        let match = true;
        for (let i = 0; i < ready.length; i++) {
          if (this.memRead(base + i) !== ready[i]) {
            match = false;
            break;
          }
        }
        if (match) return true;
      }
      // ~200ms emulated between yields keeps the UI responsive.
      if (sinceYield >= 200_000) {
        sinceYield = 0;
        await new Promise<void>((r) => setTimeout(r, 0));
      }
    }
    return false;
  }

  keyDown(code: number): void {
    this.native._pwa64_key_down(code);
  }

  keyUp(code: number): void {
    this.native._pwa64_key_up(code);
  }

  setJoystickType(type: number): void {
    this.native._pwa64_set_joystick_type(type);
  }

  joystick(joy1: number, joy2: number): void {
    this.native._pwa64_joystick(joy1 & 0xff, joy2 & 0xff);
  }

  /**
   * Quickload .prg/.bin then poke RUN into the BASIC buffer.
   * When autoRun is set, advances a few frames so the KERNAL drains the
   * keyboard buffer and SYS/loop programs (e.g. border.prg) actually start
   * before the host frame loop takes over.
   */
  loadPrg(data: Uint8Array, autoRun = true): void {
    const m = this.native;
    const ptr = writeBytes(m, data);
    try {
      if (!m._pwa64_quickload(ptr, data.length)) {
        throw new Error('PRG quickload failed');
      }
      if (autoRun) {
        m._pwa64_basic_run();
        // ~100ms PAL — enough for READY → RUN → SYS entry.
        for (let i = 0; i < 5; i++) this.exec(20_000);
      }
    } finally {
      freePtr(m, ptr);
    }
  }

  /**
   * Mount tape (.tap or converted .t64). Insert only — does not press Play / LOAD.
   */
  insertTape(data: Uint8Array, fileName: string): void {
    const tap = asTapImage(data, fileName);
    const m = this.native;
    m._pwa64_remove_tape();
    const ptr = writeBytes(m, tap);
    try {
      if (!m._pwa64_insert_tape(ptr, tap.length)) {
        throw new Error('Tape insert failed (need C64-TAPE-RAW v1; T64 conversion may be too large)');
      }
      m._pwa64_tape_stop();
    } finally {
      freePtr(m, ptr);
    }
  }

  removeTape(): void {
    this.native._pwa64_remove_tape();
  }

  /**
   * Mount .d64 into the WASM host buffer (chips insert when drive enabled).
   * Upstream c1541_insert_disc is still a FIXME stub — retain is bookkeeping.
   */
  insertDisc(data: Uint8Array): void {
    const m = this.native;
    m._pwa64_remove_disc();
    const ptr = writeBytes(m, data);
    try {
      if (!m._pwa64_insert_disc(ptr, data.length)) {
        throw new Error('Disk insert failed');
      }
    } finally {
      freePtr(m, ptr);
    }
  }

  removeDisc(): void {
    this.native._pwa64_remove_disc();
  }

  /**
   * Mount .d64, then host-fastload LOAD "*",8,1 (first closed PRG) + RUN.
   * Real IEC LOAD cannot work until chips finishes c1541 (insert_disc is a stub;
   * Open ROMs ship no 1541 ROMs). Typing `LOAD "*",8,1` would hang on device 8.
   * Uses the same loadPrg path as .prg (including post-RUN exec drain).
   */
  loadD64(data: Uint8Array, autoRun = true): { fileName: string } {
    this.insertDisc(data);
    const { fileName, prg } = extractStarPrgFromD64(data);
    this.loadPrg(prg, autoRun);
    return { fileName };
  }

  /**
   * Apply library software after BASIC is up.
   * - prg/bin → quickload + RUN (no tape/disc touch — boot already fresh)
   * - tap/t64 → insert tape, no play
   * - d64 → mount + extract "*" PRG + quickload + RUN
   */
  loadSoftware(fileName: string, data: Uint8Array, kind?: MediaKind): void {
    const media = kind ?? mediaKindFromFileName(fileName) ?? 'prg';
    switch (media) {
      case 'prg':
      case 'bin':
        this.loadPrg(data, true);
        break;
      case 'tap':
      case 't64':
        this.insertTape(data, fileName);
        break;
      case 'd64':
        this.loadD64(data, true);
        break;
      default:
        throw new Error(`Unsupported media: ${fileName}`);
    }
  }

  frameInfo(): {
    fbPtr: number;
    fbW: number;
    fbH: number;
    sx: number;
    sy: number;
    sw: number;
    sh: number;
    palPtr: number;
  } {
    const m = this.native;
    return {
      fbPtr: m._pwa64_fb_ptr(),
      fbW: m._pwa64_fb_width(),
      fbH: m._pwa64_fb_height(),
      sx: m._pwa64_screen_x(),
      sy: m._pwa64_screen_y(),
      sw: m._pwa64_screen_w(),
      sh: m._pwa64_screen_h(),
      palPtr: m._pwa64_palette_ptr(),
    };
  }

  /** Drain SID samples into `out` (float -1..1). Returns count written. */
  readAudio(out: Float32Array): number {
    const m = this.native;
    if (this.audioScratchSize < out.length) {
      if (this.audioScratch) freePtr(m, this.audioScratch);
      this.audioScratch = m._malloc(out.length * 4);
      this.audioScratchSize = out.length;
    }
    const n = m._pwa64_audio_read(this.audioScratch, out.length);
    if (n > 0) {
      const view = new Float32Array(m.HEAPF32.buffer, this.audioScratch, n);
      out.set(view);
    }
    return n;
  }

  /** Always read fresh views — memory may grow. */
  get heapU8(): Uint8Array {
    return this.native.HEAPU8;
  }

  get heapU32(): Uint32Array {
    return this.native.HEAPU32;
  }
}
