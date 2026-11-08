/**
 * Web Gamepad API → chips joystick masks + menu navigation.
 */

import { JOY } from '../emu/machine';
import { setPadJoy } from './input';

const DEAD = 0.42;
const FIRE_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11];

export type GamepadHandlers = {
  onOpenMenu: () => void;
  onResume: () => void;
  onReset: () => void;
  isMenuOpen: () => boolean;
  canResume: () => boolean;
  getSinglePadPlayer: () => 1 | 2;
  onMenuConfirm: () => void;
  onPadCountChange?: (count: number) => void;
};

function pressed(b: GamepadButton | undefined): boolean {
  if (!b) return false;
  return b.pressed || b.value > 0.5;
}

const axisLive = new Map<string, boolean[]>();

function liveKey(gp: Gamepad): string {
  return `${gp.index}:${gp.id}`;
}

function axis(gp: Gamepad, i: number): number {
  if (i >= gp.axes.length) return 0;
  const v = gp.axes[i];
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  let flags = axisLive.get(liveKey(gp));
  if (!flags) {
    flags = [];
    axisLive.set(liveKey(gp), flags);
  }
  if (Math.abs(v) < 0.55) flags[i] = true;
  if (!flags[i] && Math.abs(v) > 0.9) return 0;
  return v;
}

function readStick(gp: Gamepad): number {
  const lx = axis(gp, 0);
  const ly = axis(gp, 1);
  let mask = 0;
  if (pressed(gp.buttons[12]) || ly < -DEAD) mask |= JOY.UP;
  if (pressed(gp.buttons[13]) || ly > DEAD) mask |= JOY.DOWN;
  if (pressed(gp.buttons[14]) || lx < -DEAD) mask |= JOY.LEFT;
  if (pressed(gp.buttons[15]) || lx > DEAD) mask |= JOY.RIGHT;
  for (const i of FIRE_BUTTONS) {
    if (pressed(gp.buttons[i])) {
      mask |= JOY.BTN;
      break;
    }
  }
  return mask;
}

function connectedPads(): Gamepad[] {
  if (!navigator.getGamepads) return [];
  const list = navigator.getGamepads();
  const out: Gamepad[] = [];
  for (let i = 0; i < list.length; i++) {
    const g = list[i];
    if (g && g.connected) out.push(g);
  }
  out.sort((a, b) => a.index - b.index);
  return out.slice(0, 2);
}

function menuFocusables(): HTMLElement[] {
  const nodes = document.querySelectorAll<HTMLElement>(
    '#game-select, #joystick-select, #start-btn, #open-roms-btn, #kernal-file, #basic-file, #chargen-file',
  );
  return Array.from(nodes).filter((el) => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function focusNext(dir: 1 | -1): void {
  const items = menuFocusables();
  if (!items.length) return;
  const active = document.activeElement as HTMLElement | null;
  let idx = items.findIndex((el) => el === active || el.contains(active));
  if (idx < 0) idx = dir > 0 ? -1 : 0;
  items[(idx + dir + items.length) % items.length]!.focus();
}

function nudgeSelect(dir: 1 | -1): void {
  const el = document.activeElement;
  if (!(el instanceof HTMLSelectElement)) return;
  const max = el.options.length - 1;
  if (max < 0) return;
  el.selectedIndex = Math.max(0, Math.min(max, el.selectedIndex + dir));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export function installGamepad(handlers: GamepadHandlers): { dispose: () => void } | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }

  let raf = 0;
  let alive = true;
  let lastPadCount = -1;
  let prevSelect = false;
  let prevStart = false;
  let prevMenuUp = false;
  let prevMenuDown = false;
  let prevMenuLeft = false;
  let prevMenuRight = false;
  let prevConfirm = false;
  let prevBack = false;

  const poll = () => {
    if (!alive) return;
    const pads = connectedPads();
    if (pads.length !== lastPadCount) {
      lastPadCount = pads.length;
      handlers.onPadCountChange?.(pads.length);
    }

    const menuOpen = handlers.isMenuOpen();
    if (!menuOpen) {
      if (pads.length >= 2) {
        setPadJoy(readStick(pads[0]!), readStick(pads[1]!));
      } else if (pads.length === 1) {
        const mask = readStick(pads[0]!);
        if (handlers.getSinglePadPlayer() === 1) setPadJoy(mask, 0);
        else setPadJoy(0, mask);
      } else {
        setPadJoy(0, 0);
      }
    } else {
      setPadJoy(0, 0);
    }

    const ui = pads[0];
    if (ui) {
      const selectBtn = pressed(ui.buttons[8]);
      const startBtn = pressed(ui.buttons[9]);
      const conf = pressed(ui.buttons[0]);
      const back = pressed(ui.buttons[1]);
      const up = pressed(ui.buttons[12]) || axis(ui, 1) < -DEAD;
      const down = pressed(ui.buttons[13]) || axis(ui, 1) > DEAD;
      const left = pressed(ui.buttons[14]) || axis(ui, 0) < -DEAD;
      const right = pressed(ui.buttons[15]) || axis(ui, 0) > DEAD;

      if (menuOpen) {
        if (up && !prevMenuUp) focusNext(-1);
        if (down && !prevMenuDown) focusNext(1);
        if (left && !prevMenuLeft) nudgeSelect(-1);
        if (right && !prevMenuRight) nudgeSelect(1);
        if ((conf && !prevConfirm) || (startBtn && !prevStart)) handlers.onMenuConfirm();
        if (((back && !prevBack) || (selectBtn && !prevSelect)) && handlers.canResume()) {
          handlers.onResume();
        }
      } else {
        if (selectBtn && !prevSelect) handlers.onOpenMenu();
        if (startBtn && !prevStart) handlers.onReset();
      }

      prevSelect = selectBtn;
      prevStart = startBtn;
      prevMenuUp = up;
      prevMenuDown = down;
      prevMenuLeft = left;
      prevMenuRight = right;
      prevConfirm = conf;
      prevBack = back;
    } else {
      prevSelect = prevStart = prevMenuUp = prevMenuDown = prevMenuLeft = prevMenuRight = prevConfirm =
        prevBack = false;
    }

    raf = requestAnimationFrame(poll);
  };

  const bump = () => {
    const aliveKeys = new Set(connectedPads().map(liveKey));
    for (const key of axisLive.keys()) {
      if (!aliveKeys.has(key)) axisLive.delete(key);
    }
  };

  window.addEventListener('gamepadconnected', bump);
  window.addEventListener('gamepaddisconnected', bump);
  raf = requestAnimationFrame(poll);

  return {
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('gamepadconnected', bump);
      window.removeEventListener('gamepaddisconnected', bump);
      setPadJoy(0, 0);
    },
  };
}
