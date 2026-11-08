/**
 * VirtualC64 / vc64web adapter — self-hosted iframe + postMessage control.
 * Keeps a small host-facing API for the Videopac-style shell.
 */

import {
  firstClosedPrgNameFromD64,
  mediaKindFromFileName,
  type MediaKind,
} from './media';

export const JOY = {
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  BTN: 1 << 4,
} as const;

/** Kept for call-site compatibility; vc64web ports are configured in the iframe. */
export const JOY_TYPE = {
  NONE: 0,
  DIGITAL_1: 1,
  DIGITAL_2: 2,
  DIGITAL_12: 3,
} as const;

export type FirmwareSet = {
  kernal: Uint8Array;
  basic: Uint8Array;
  chargen: Uint8Array;
  /** 1541 DOS ROM — required for real .d64 mount/load. */
  floppy?: Uint8Array | null;
};

export type BootSoftware = {
  fileName: string;
  data: Uint8Array;
  kind?: MediaKind;
};

export type StartOptions = {
  container: HTMLElement;
  firmware: FirmwareSet;
  software: BootSoftware;
  /** Active joystick port for host-driven stick (touch / gamepad / desktop joy mode). */
  joyPort: 1 | 2;
  touchDevice: boolean;
  /** Called when Esc is pressed inside the emulator iframe. */
  onMenu?: () => void;
  /** Called when the iframe requests mute toggle (unused; host owns M). */
  onReady?: () => void;
};

function bytesToBase64(data: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < data.length; i += chunk) {
    binary += String.fromCharCode(...data.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class C64Machine {
  private iframe: HTMLIFrameElement | null = null;
  private ready = false;
  private paused = false;
  private lastJoy1 = 0;
  private lastJoy2 = 0;
  private onMenu: (() => void) | null = null;
  private messageHandler: ((ev: MessageEvent) => void) | null = null;
  private injectTries = 0;

  async init(): Promise<void> {
    // No WASM preload — assets load with the iframe on Start.
  }

  get isReady(): boolean {
    return this.ready;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Boot (or reboot) the self-hosted vc64web iframe with IndexedDB ROMs + software.
   */
  async start(opts: StartOptions): Promise<void> {
    this.stop();
    this.onMenu = opts.onMenu ?? null;
    this.paused = false;
    this.ready = false;
    this.lastJoy1 = 0;
    this.lastJoy2 = 0;

    const kind =
      opts.software.kind ??
      mediaKindFromFileName(opts.software.fileName) ??
      'prg';

    if ((kind === 'd64' || kind === 'g64') && !opts.firmware.floppy?.length) {
      throw new Error(
        'Disk images need a 1541 drive ROM. Open Advanced under Software, upload a 16/32 KiB 1541 ROM (not a .d64), then Start again.',
      );
    }

    const isDisk = kind === 'd64' || kind === 'g64';
    const config: Record<string, unknown> = {
      navbar: false,
      wide: true,
      border: 0.35,
      dialog_on_missing_roms: false,
      // Disks: silent mount (native LOAD/RUN is skipped when false — host drives it).
      // PRG/T64/CRT: omit so vc64web auto-insert + auto-RUN works.
      ...(isDisk ? { dialog_on_disk: false } : {}),
      // Host owns touch stick / gamepad / keyboard↔joystick; keep emu ports idle.
      port1: false,
      port2: false,
      touch: false,
    };

    const hash = encodeURIComponent(JSON.stringify(config));
    const iframe = document.createElement('iframe');
    iframe.id = 'vc64-frame';
    iframe.title = 'VirtualC64';
    iframe.setAttribute('allow', 'autoplay; gamepad');
    iframe.setAttribute('allowfullscreen', 'true');
    // Same-origin self-hosted build under /vc64/
    iframe.src = `/vc64/index.html#${hash}`;
    iframe.style.cssText =
      'border:0;width:100%;height:100%;display:block;background:#000;';

    opts.container.replaceChildren(iframe);
    this.iframe = iframe;

    const samesite = {
      name: opts.software.fileName,
      bin: opts.software.data,
      kernal_rom: opts.firmware.kernal,
      basic_rom: opts.firmware.basic,
      charset_rom: opts.firmware.chargen,
      ...(opts.firmware.floppy?.length
        ? { floppy_rom: opts.firmware.floppy }
        : {}),
    };

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('VirtualC64 iframe timed out'));
      }, 45000);

      const onMsg = (ev: MessageEvent) => {
        if (ev.source !== iframe.contentWindow) return;
        const data = ev.data;
        if (!data || typeof data !== 'object') return;
        if (data.msg === 'render_run_state') {
          // First run-state poll ⇒ emu UI is up; inject ROMs + software.
          if (!this.ready) {
            this.ready = true;
            this.injectPayload(samesite, kind);
            // Re-assert hotkeys in case the document was rewritten during boot.
            this.installIframeHotkeys(true);
            opts.onReady?.();
            window.clearTimeout(timeout);
            resolve();
            // Keep onMsg for Esc/Tab + disk-ready handshake (do not removeListener).
          }
        } else if (data.msg === 'pwa64_menu') {
          this.onMenu?.();
        } else if (data.msg === 'pwa64_runstop') {
          this.sendScript(`wasm_schedule_key(7, 7, 1, 0); wasm_schedule_key(7, 7, 0, 2);`);
        } else if (data.msg === 'pwa64_disk_ready') {
          this.finishDiskAutostart();
        }
      };

      this.messageHandler = onMsg;
      window.addEventListener('message', onMsg);

      iframe.addEventListener('load', () => {
        // Install Esc/Tab capture BEFORE vc64/emscripten registers its own
        // capture keydown handlers (those call stopImmediatePropagation).
        this.installIframeHotkeys();
        // Kick state polling so we get render_run_state (player does this too).
        this.startStatePoll();
      });
    });
  }

  private statePoller: number | null = null;

  private startStatePoll(): void {
    this.stopStatePoll();
    this.statePoller = window.setInterval(() => {
      this.post('poll_state');
    }, 900);
  }

  private stopStatePoll(): void {
    if (this.statePoller != null) {
      clearInterval(this.statePoller);
      this.statePoller = null;
    }
  }

  private injectPayload(
    samesite: {
      name: string;
      bin: Uint8Array;
      kernal_rom: Uint8Array;
      basic_rom: Uint8Array;
      charset_rom: Uint8Array;
      floppy_rom?: Uint8Array;
    },
    kind: MediaKind,
  ): void {
    const win = this.iframe?.contentWindow;
    if (!win) return;

    const descriptor: Record<string, unknown> = {
      cmd: 'load',
      file_name: samesite.name,
      file: samesite.bin,
      kernal_rom: samesite.kernal_rom,
      basic_rom: samesite.basic_rom,
      charset_rom: samesite.charset_rom,
    };
    if (samesite.floppy_rom) descriptor.floppy_rom = samesite.floppy_rom;

    win.postMessage(descriptor, '*');

    // TAP always opens a modal in stock UI — auto-confirm insert + play.
    if (kind === 'tap') {
      window.setTimeout(() => {
        this.sendScript(`
          try {
            if (window.jQuery) {
              jQuery('#auto_load').prop('checked', true);
              jQuery('#auto_press_play').prop('checked', true);
              jQuery('#auto_run').prop('checked', false);
              jQuery('#button_insert_file').click();
            }
          } catch (e) { console.warn(e); }
        `);
      }, 400);
    }

    // D64/G64: dialog_on_disk:false mounts silently but skips LOAD/RUN.
    // Prefer a clean BASIC SYS stub over raw LOAD "*" (first dir entry is often
    // a Remembers/Yeti packer that jams under Open ROMs).
    if (kind === 'd64' || kind === 'g64') {
      const bootName =
        kind === 'd64' ? firstClosedPrgNameFromD64(samesite.bin) : '';
      this.scheduleDiskAutostart(bootName || '*');
    }

    // Hide leftover chrome inside the same-origin iframe.
    this.injectTries = 0;
    this.hideIframeChrome();
  }

  private pendingDiskLoadCmd: string | null = null;
  private diskReadyPoller: number | null = null;

  /**
   * After silent disk mount: poll until BASIC READY, then LOAD "boot",8,1 + RUN.
   * Host-driven (not hash `buttons`) so we don't depend on vc64 IndexedDB.
   */
  private scheduleDiskAutostart(loadName = '*'): void {
    // Escape embedded quotes in CBM file names (rare).
    const safe = loadName.replace(/"/g, '');
    this.pendingDiskLoadCmd = `load"${safe}",8,1:\n`;
    if (this.diskReadyPoller != null) {
      clearInterval(this.diskReadyPoller);
      this.diskReadyPoller = null;
    }
    let ticks = 0;
    this.diskReadyPoller = window.setInterval(() => {
      ticks++;
      if (ticks > 80) {
        this.finishDiskAutostart();
        return;
      }
      this.sendScript(`
        (function () {
          try {
            if (typeof wasm_get_cpu_cycles !== 'function' || typeof wasm_rom_info !== 'function') return;
            var info = JSON.parse(wasm_rom_info());
            var k = (info.kernal || '').toLowerCase();
            // Match vc64 wasm_ready_after_reset: mega/Open ROMs ~500k, stock ~2.7M.
            var fast = k.indexOf('mega') === 0 || /m\\.e\\.g\\.a/.test(k) || k.indexOf('patched') === 0;
            var need = fast ? 600000 : 2800000;
            if (wasm_get_cpu_cycles() >= need) {
              parent.postMessage({ msg: 'pwa64_disk_ready' }, '*');
            }
          } catch (e) { /* keep polling */ }
        })();
      `);
    }, 150);
  }

  private finishDiskAutostart(): void {
    if (this.diskReadyPoller != null) {
      clearInterval(this.diskReadyPoller);
      this.diskReadyPoller = null;
    }
    const loadCmd = this.pendingDiskLoadCmd;
    if (!loadCmd) return;
    this.pendingDiskLoadCmd = null;
    window.setTimeout(() => {
      this.sendScript(`
        (async function () {
          try {
            console.log('PWA64 disk LOAD *');
            wasm_auto_type(${JSON.stringify(loadCmd)});
            await disk_loading_finished();
            console.log('PWA64 disk RUN');
            wasm_auto_type('\\nrun:\\n');
          } catch (e) {
            console.error('PWA64 disk autostart failed', e);
          }
        })();
      `);
    }, 500);
  }

  private hideIframeChrome(): void {
    const doc = this.iframe?.contentDocument;
    if (!doc) return;
    try {
      if (!doc.getElementById('pwa64-chrome-hide')) {
        const style = doc.createElement('style');
        style.id = 'pwa64-chrome-hide';
        style.textContent = `
          #button_show_menu,
          #navbar, nav.navbar, .navbar,
          #player_container > div:not(:first-child) {
            display: none !important;
            visibility: hidden !important;
            pointer-events: none !important;
            opacity: 0 !important;
          }
          body { overflow: hidden !important; background: #000 !important; }
          #canvas, canvas.emscripten, #screen { margin: 0 auto !important; }
        `;
        doc.head?.appendChild(style);
      }
    } catch {
      if (this.injectTries++ < 20) {
        window.setTimeout(() => this.hideIframeChrome(), 200);
      }
    }
  }

  /**
   * Fallback Esc/Tab hooks. Primary path is vc64/js/pwa64-bridge.js (loads
   * before emscripten and wraps keydown). Parent window listeners never see
   * keys while the iframe has focus.
   */
  private installIframeHotkeys(force = false): void {
    const win = this.iframe?.contentWindow;
    const doc = this.iframe?.contentDocument;
    if (!win || !doc) return;
    try {
      const flag = win as unknown as {
        __pwa64Hotkeys?: boolean;
        __pwa64HotkeyHandler?: (e: KeyboardEvent) => void;
        __pwa64Bridge?: boolean;
      };
      // Bridge already owns Esc when present.
      if (flag.__pwa64Bridge && !force) {
        flag.__pwa64Hotkeys = true;
        return;
      }
      if (flag.__pwa64Hotkeys && !force) return;
      if (flag.__pwa64HotkeyHandler) {
        win.removeEventListener('keydown', flag.__pwa64HotkeyHandler, true);
        doc.removeEventListener('keydown', flag.__pwa64HotkeyHandler, true);
      }
      const handler = (e: KeyboardEvent) => {
        if (e.code === 'Escape' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          win.parent.postMessage({ msg: 'pwa64_menu' }, '*');
          return;
        }
        if (e.code === 'Tab' || e.key === 'Tab') {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          win.parent.postMessage({ msg: 'pwa64_runstop' }, '*');
        }
      };
      win.addEventListener('keydown', handler, true);
      doc.addEventListener('keydown', handler, true);
      flag.__pwa64Hotkeys = true;
      flag.__pwa64HotkeyHandler = handler;
    } catch {
      window.setTimeout(() => this.installIframeHotkeys(true), 200);
    }
  }

  /** Tear down iframe and listeners. */
  stop(): void {
    this.stopStatePoll();
    if (this.diskReadyPoller != null) {
      clearInterval(this.diskReadyPoller);
      this.diskReadyPoller = null;
    }
    this.pendingDiskLoadCmd = null;
    if (this.messageHandler) {
      window.removeEventListener('message', this.messageHandler);
      this.messageHandler = null;
    }
    if (this.iframe) {
      this.iframe.remove();
      this.iframe = null;
    }
    this.ready = false;
    this.paused = false;
  }

  pause(): void {
    if (!this.ready || this.paused) return;
    this.post('button_run()');
    this.paused = true;
  }

  resume(): void {
    if (!this.ready || this.paused) return;
    this.post('button_run()');
    this.paused = false;
    this.focus();
  }

  reset(): void {
    this.sendScript('wasm_reset(); reset_keyboard && reset_keyboard();');
    this.paused = false;
  }

  softReset(): void {
    this.sendScript(
      'if (typeof Module !== "undefined" && Module._wasm_soft_reset) Module._wasm_soft_reset(); else wasm_reset();',
    );
    this.paused = false;
  }

  setJoystickType(_type: number): void {
    // Host drives sticks via wasm_joystick; ports stay "none" in the iframe.
  }

  setJoyPort(_port: 1 | 2): void {
    // Port selection is applied by the host when publishing stick masks.
  }

  focus(): void {
    this.iframe?.contentWindow?.focus();
    this.iframe?.focus();
  }

  /** Merge host stick masks into vc64web wasm_joystick commands. */
  joystick(joy1: number, joy2: number): void {
    if (!this.ready) return;
    this.syncJoyPort(1, joy1, this.lastJoy1);
    this.syncJoyPort(2, joy2, this.lastJoy2);
    this.lastJoy1 = joy1;
    this.lastJoy2 = joy2;
  }

  private syncJoyPort(port: 1 | 2, next: number, prev: number): void {
    if (next === prev) return;
    const cmds: string[] = [];
    const bit = (mask: number, flag: number) => (mask & flag) !== 0;

    const axis = (
      flagPos: number,
      flagNeg: number,
      pullPos: string,
      pullNeg: string,
      release: string,
    ) => {
      const nPos = bit(next, flagPos);
      const nNeg = bit(next, flagNeg);
      const pPos = bit(prev, flagPos);
      const pNeg = bit(prev, flagNeg);
      if (nPos && !pPos) cmds.push(`${port}${pullPos}`);
      else if (nNeg && !pNeg) cmds.push(`${port}${pullNeg}`);
      else if (!nPos && !nNeg && (pPos || pNeg)) cmds.push(`${port}${release}`);
      else if (nPos && pNeg) cmds.push(`${port}${pullPos}`);
      else if (nNeg && pPos) cmds.push(`${port}${pullNeg}`);
    };

    axis(JOY.RIGHT, JOY.LEFT, 'PULL_RIGHT', 'PULL_LEFT', 'RELEASE_X');
    axis(JOY.UP, JOY.DOWN, 'PULL_UP', 'PULL_DOWN', 'RELEASE_Y');

    const nFire = bit(next, JOY.BTN);
    const pFire = bit(prev, JOY.BTN);
    if (nFire && !pFire) cmds.push(`${port}PRESS_FIRE`);
    else if (!nFire && pFire) cmds.push(`${port}RELEASE_FIRE`);

    if (!cmds.length) return;
    const script = cmds.map((c) => `emit_joystick_cmd('${c}');`).join('');
    this.sendScript(script);
  }

  /**
   * Desktop keyboard mode: forward a browser key into the iframe's key pipeline.
   */
  forwardKey(e: KeyboardEvent, down: boolean): void {
    if (!this.ready) return;
    const code = JSON.stringify(e.code);
    const key = JSON.stringify(e.key);
    if (down) {
      this.sendScript(`
        (function(){
          if (typeof translateKey2 !== 'function' || typeof wasm_schedule_key !== 'function') return;
          var c64code = translateKey2(${code}, ${key}, false);
          if (!c64code) return;
          if (c64code.modifier) wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 1, 0);
          wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 1, 0);
        })();
      `);
    } else {
      this.sendScript(`
        (function(){
          if (typeof translateKey2 !== 'function' || typeof wasm_schedule_key !== 'function') return;
          var c64code = translateKey2(${code}, ${key}, false);
          if (!c64code) return;
          wasm_schedule_key(c64code.raw_key[0], c64code.raw_key[1], 0, 0);
          if (c64code.modifier) wasm_schedule_key(c64code.modifier[0], c64code.modifier[1], 0, 0);
        })();
      `);
    }
  }

  /** Tab → RUN/STOP */
  pressRunStop(): void {
    this.sendScript(
      `wasm_schedule_key(7, 7, 1, 0); setTimeout(function(){ wasm_schedule_key(7, 7, 0, 0); }, 80);`,
    );
  }

  toggleMute(): void {
    this.post('toggle_audio()');
  }

  private post(data: unknown): void {
    this.iframe?.contentWindow?.postMessage(data, '*');
  }

  sendScript(script: string): void {
    this.post({ cmd: 'script', script });
  }

  /** @deprecated chips API — no-op retained so old call sites compile during edit. */
  keyDown(_code: number): void {}
  keyUp(_code: number): void {}
  boot(_fw: FirmwareSet): void {}
  exec(_us: number): void {}
  loadSoftware(_fileName: string, _data: Uint8Array, _kind?: MediaKind): void {}

  /** Debug helper for base64 size checks. */
  static toBase64(data: Uint8Array): string {
    return bytesToBase64(data);
  }
}
