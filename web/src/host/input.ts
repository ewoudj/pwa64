/**
 * Browser keyboard → VirtualC64 (via host bridge) + host hotkeys.
 *
 * Desktop joystick mode: arrows/fire → stick masks.
 * Desktop keyboard mode: keys forwarded into the vc64web iframe.
 * Esc = menu (host). Tab = RUN/STOP.
 */

import type { C64Machine } from '../emu/machine';

export type DesktopInputMode = 'keyboard' | 'joystick';

export type HostKeyHandlers = {
  onReset?: () => void;
  onMute?: () => void;
  onMenu?: () => void;
  /** Active joystick port for keyboard-stick mapping. */
  getJoystickPort?: () => 1 | 2;
  /**
   * Desktop input mode. Joystick: arrows/fire → stick masks.
   * Keyboard: browser keys → emulator.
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
    if (e.code === 'Tab') {
      machine.pressRunStop();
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

    // Keyboard mode: forward into VirtualC64.
    if (!stickMode() && !e.repeat) {
      machine.forwardKey(e, true);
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
    if (!stickMode()) {
      machine.forwardKey(e, false);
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
