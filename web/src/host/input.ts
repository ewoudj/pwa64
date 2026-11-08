/**
 * Browser keyboard → chips C64 key codes + host hotkeys.
 *
 * chips remaps Space/cursors inside c64_key_down when joystick_type is DIGITAL_*,
 * so keyboard mode must use JOY_TYPE.NONE and send keys via keyDown/keyUp.
 */

import type { C64Machine } from '../emu/machine';

export type DesktopInputMode = 'keyboard' | 'joystick';

/** Map KeyboardEvent.code → chips c64_key / ASCII. */
const codeMap: Record<string, number> = {
  Space: 0x20,
  Enter: 0x0d,
  Backspace: 0x01,
  ArrowLeft: 0x08,
  ArrowRight: 0x09,
  ArrowDown: 0x0a,
  ArrowUp: 0x0b,
  Home: 0x0c,
  Tab: 0x03, // RUN/STOP (Esc is menu-only; never sends STOP)
  ControlLeft: 0x0e, // CTRL (was Tab stand-in)
  ControlRight: 0x0e,
};

function charKey(e: KeyboardEvent): number | null {
  if (e.key.length === 1) {
    const ch = e.key.toUpperCase();
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x5f) return code;
    if (code >= 0x61 && code <= 0x7a) return code - 0x20;
  }
  return null;
}

function specialKey(code: string): number | null {
  switch (code) {
    case 'F1':
      return 0xf1;
    case 'F2':
      return 0xf2;
    case 'F3':
      return 0xf3;
    case 'F4':
      return 0xf4;
    case 'F5':
      return 0xf5;
    case 'F6':
      return 0xf6;
    case 'F7':
      return 0xf7;
    case 'F8':
      return 0xf8;
    case 'PageUp':
      return 0xff; // RESTORE
    default:
      return codeMap[code] ?? null;
  }
}

function resolveC64Key(e: KeyboardEvent): number | null {
  return specialKey(e.code) ?? charKey(e);
}

export type HostKeyHandlers = {
  onReset?: () => void;
  onMute?: () => void;
  onMenu?: () => void;
  /** Active joystick port for keyboard-stick mapping. */
  getJoystickPort?: () => 1 | 2;
  /**
   * Desktop input mode. Joystick: arrows/fire → stick masks.
   * Keyboard: browser keys → c64_key_down/up (host must set JOY_TYPE.NONE).
   * Touch devices omit this (virtual stick only; physical keys still type).
   */
  getInputMode?: () => DesktopInputMode;
};

export function installInput(
  machine: C64Machine,
  handlers: HostKeyHandlers = {},
): () => void {
  const mode = (): DesktopInputMode => handlers.getInputMode?.() ?? 'keyboard';
  const stickMode = (): boolean => mode() === 'joystick' && !!handlers.getJoystickPort;

  const down = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLElement) {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    }

    if (e.code === 'KeyR' && !e.repeat && (e.ctrlKey || e.metaKey)) {
      handlers.onReset?.();
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape') {
      handlers.onMenu?.();
      e.preventDefault();
      return;
    }
    // Mute only in joystick mode so M reaches the C64 keyboard otherwise.
    if (
      stickMode() &&
      e.code === 'KeyM' &&
      !e.repeat &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      handlers.onMute?.();
      e.preventDefault();
      return;
    }

    // Joystick mode: arrows + fire via c64_joystick masks (not c64_key_*).
    if (stickMode()) {
      const port = handlers.getJoystickPort!();
      let mask = 0;
      if (e.code === 'ArrowUp') mask = 1 << 0;
      if (e.code === 'ArrowDown') mask = 1 << 1;
      if (e.code === 'ArrowLeft') mask = 1 << 2;
      if (e.code === 'ArrowRight') mask = 1 << 3;
      if (
        e.code === 'ControlLeft' ||
        e.code === 'ControlRight' ||
        e.code === 'KeyZ' ||
        e.code === 'Space'
      ) {
        mask = 1 << 4;
      }
      if (mask) {
        joyKeys[e.code] = mask;
        applyJoyKeys(machine, port);
        e.preventDefault();
        return;
      }
    }

    const key = resolveC64Key(e);
    if (key !== null) {
      machine.keyDown(key);
      e.preventDefault();
    }
  };

  const up = (e: KeyboardEvent) => {
    if (joyKeys[e.code] !== undefined) {
      delete joyKeys[e.code];
      const port = handlers.getJoystickPort?.() ?? 2;
      applyJoyKeys(machine, port);
      e.preventDefault();
      return;
    }
    const key = resolveC64Key(e);
    if (key !== null) {
      machine.keyUp(key);
      e.preventDefault();
    }
  };

  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    clearKeyJoy(machine);
  };
}

/** Drop keyboard-stick bits (e.g. when switching to keyboard mode). */
export function clearKeyJoy(machine?: C64Machine | null): void {
  for (const k of Object.keys(joyKeys)) delete joyKeys[k];
  keyJoy1 = 0;
  keyJoy2 = 0;
  importJoyState(machine ?? joyMachine);
}

const joyKeys: Record<string, number> = {};
let keyJoy1 = 0;
let keyJoy2 = 0;

function applyJoyKeys(machine: C64Machine, port: 1 | 2): void {
  let mask = 0;
  for (const v of Object.values(joyKeys)) mask |= v;
  if (port === 1) keyJoy1 = mask;
  else keyJoy2 = mask;
  // Touch/gamepad merge happens in joyState
  importJoyState(machine);
}

/** Shared joystick state merged from keyboard / touch / gamepad. */
let touchJoy1 = 0;
let touchJoy2 = 0;
let padJoy1 = 0;
let padJoy2 = 0;
let joyMachine: C64Machine | null = null;

export function bindJoyMachine(m: C64Machine): void {
  joyMachine = m;
}

export function setTouchJoy(port: 1 | 2, mask: number): void {
  if (port === 1) touchJoy1 = mask;
  else touchJoy2 = mask;
  importJoyState(joyMachine);
}

export function setPadJoy(j1: number, j2: number): void {
  padJoy1 = j1;
  padJoy2 = j2;
  importJoyState(joyMachine);
}

function importJoyState(machine: C64Machine | null): void {
  if (!machine) return;
  machine.joystick(keyJoy1 | touchJoy1 | padJoy1, keyJoy2 | touchJoy2 | padJoy2);
}
