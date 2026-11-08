/**
 * Browser keyboard → chips C64 key codes + host hotkeys.
 */

import type { C64Machine } from '../emu/machine';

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
  Escape: 0x03, // STOP — host may intercept Esc for menu first
  Tab: 0x0e, // CTRL stand-in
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

export type HostKeyHandlers = {
  onReset?: () => void;
  onMute?: () => void;
  onMenu?: () => void;
  /** When true, arrow keys drive joystick instead of cursor. */
  getJoystickMask?: () => { port: 1 | 2 };
};

export function installInput(
  machine: C64Machine,
  handlers: HostKeyHandlers = {},
): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.code === 'KeyR' && !e.repeat && (e.ctrlKey || e.metaKey)) {
      handlers.onReset?.();
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Only mute when not typing letters into a field — we have no text fields in play
      handlers.onMute?.();
      e.preventDefault();
      return;
    }
    if (e.code === 'Escape') {
      handlers.onMenu?.();
      e.preventDefault();
      return;
    }

    // Joystick via arrows + Ctrl fire when playing
    if (handlers.getJoystickMask) {
      const joy = handlers.getJoystickMask();
      let mask = 0;
      if (e.code === 'ArrowUp') mask = 1 << 0;
      if (e.code === 'ArrowDown') mask = 1 << 1;
      if (e.code === 'ArrowLeft') mask = 1 << 2;
      if (e.code === 'ArrowRight') mask = 1 << 3;
      if (e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyZ') mask = 1 << 4;
      if (mask) {
        // Merged in joy state module — signal via custom path
        joyKeys[e.code] = mask;
        applyJoyKeys(machine, joy.port);
        e.preventDefault();
        return;
      }
    }

    const sp = specialKey(e.code);
    const ch = charKey(e);
    const key = sp ?? ch;
    if (key !== null) {
      machine.keyDown(key);
      e.preventDefault();
    }
  };

  const up = (e: KeyboardEvent) => {
    if (handlers.getJoystickMask && joyKeys[e.code] !== undefined) {
      delete joyKeys[e.code];
      applyJoyKeys(machine, handlers.getJoystickMask().port);
      e.preventDefault();
      return;
    }
    const sp = specialKey(e.code);
    const ch = charKey(e);
    const key = sp ?? ch;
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
    for (const k of Object.keys(joyKeys)) delete joyKeys[k];
  };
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
