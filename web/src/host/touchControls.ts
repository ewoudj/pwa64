/**
 * Virtual stick (left) + fire (right) for phones/tablets → chips joystick masks.
 */

import { isPhoneOrTablet } from './device';
import { setTouchJoy } from './input';
import { JOY } from '../emu/machine';

const DEAD = 0.28;

export type TouchControlsHandle = {
  setEnabled: (on: boolean) => void;
  setPlayer: (player: 1 | 2) => void;
  dispose: () => void;
};

export function installTouchControls(root: HTMLElement): TouchControlsHandle | null {
  if (!isPhoneOrTablet()) return null;

  const layer = document.createElement('div');
  layer.id = 'touch-controls';
  layer.className = 'touch-controls';
  layer.innerHTML = `
    <div class="touch-zone stick-zone" id="stick-zone">
      <div class="stick-visual ghost" id="stick-visual">
        <div class="stick-base"></div>
        <div class="stick-knob" id="stick-knob"></div>
      </div>
    </div>
    <div class="touch-zone fire-zone" id="fire-zone">
      <div class="fire-visual ghost" id="fire-visual"></div>
    </div>
  `;
  root.appendChild(layer);

  const stickZone = layer.querySelector<HTMLElement>('#stick-zone')!;
  const stickVisual = layer.querySelector<HTMLElement>('#stick-visual')!;
  const stickKnob = layer.querySelector<HTMLElement>('#stick-knob')!;
  const fireZone = layer.querySelector<HTMLElement>('#fire-zone')!;
  const fireVisual = layer.querySelector<HTMLElement>('#fire-visual')!;

  let enabled = false;
  let player: 1 | 2 = 2; // C64 games usually read port 2
  let stickId: number | null = null;
  let fireId: number | null = null;
  let originX = 0;
  let originY = 0;
  let stickMask = 0;
  let fireMask = 0;
  const radius = () => Math.min(stickZone.clientWidth, stickZone.clientHeight) * 0.22;

  function publish(): void {
    setTouchJoy(player, stickMask | fireMask);
  }

  function clearOtherPort(): void {
    setTouchJoy(player === 1 ? 2 : 1, 0);
  }

  function placeGhosts(): void {
    stickVisual.style.left = '50%';
    stickVisual.style.top = '62%';
    stickKnob.style.transform = 'translate(0, 0)';
    stickVisual.classList.add('ghost');
    stickVisual.classList.remove('active');
    stickVisual.hidden = false;
    fireVisual.style.left = '50%';
    fireVisual.style.top = '62%';
    fireVisual.classList.add('ghost');
    fireVisual.classList.remove('active');
    fireVisual.hidden = false;
  }

  function applyStick(dx: number, dy: number): void {
    const r = radius();
    const len = Math.hypot(dx, dy) || 1;
    const clamped = Math.min(len, r);
    const nx = (dx / len) * clamped;
    const ny = (dy / len) * clamped;
    stickKnob.style.transform = `translate(${nx}px, ${ny}px)`;
    const ax = nx / r;
    const ay = ny / r;
    stickMask = 0;
    if (ax < -DEAD) stickMask |= JOY.LEFT;
    if (ax > DEAD) stickMask |= JOY.RIGHT;
    if (ay < -DEAD) stickMask |= JOY.UP;
    if (ay > DEAD) stickMask |= JOY.DOWN;
    publish();
  }

  function touchInZone(t: Touch, zone: HTMLElement): boolean {
    const node = t.target as Node | null;
    if (node && zone.contains(node)) return true;
    const r = zone.getBoundingClientRect();
    return t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom;
  }

  const onStickStart = (e: TouchEvent) => {
    if (!enabled) return;
    for (const t of Array.from(e.changedTouches)) {
      if (stickId === null && touchInZone(t, stickZone)) {
        stickId = t.identifier;
        const rect = stickZone.getBoundingClientRect();
        originX = t.clientX - rect.left;
        originY = t.clientY - rect.top;
        stickVisual.hidden = false;
        stickVisual.classList.remove('ghost');
        stickVisual.classList.add('active');
        stickVisual.style.left = `${originX}px`;
        stickVisual.style.top = `${originY}px`;
        stickKnob.style.transform = 'translate(0, 0)';
        e.preventDefault();
      }
    }
  };

  const onFireStart = (e: TouchEvent) => {
    if (!enabled) return;
    for (const t of Array.from(e.changedTouches)) {
      if (fireId === null && touchInZone(t, fireZone)) {
        fireId = t.identifier;
        const rect = fireZone.getBoundingClientRect();
        fireVisual.hidden = false;
        fireVisual.classList.remove('ghost');
        fireVisual.classList.add('active');
        fireVisual.style.left = `${t.clientX - rect.left}px`;
        fireVisual.style.top = `${t.clientY - rect.top}px`;
        fireMask = JOY.BTN;
        publish();
        e.preventDefault();
      }
    }
  };

  const onMove = (e: TouchEvent) => {
    if (!enabled || stickId === null) return;
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === stickId) {
        const rect = stickZone.getBoundingClientRect();
        applyStick(t.clientX - rect.left - originX, t.clientY - rect.top - originY);
        e.preventDefault();
      }
    }
  };

  const onEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === stickId) {
        stickId = null;
        stickMask = 0;
        publish();
        if (enabled) placeGhosts();
        else {
          stickVisual.hidden = true;
          stickVisual.classList.remove('active', 'ghost');
        }
      }
      if (t.identifier === fireId) {
        fireId = null;
        fireMask = 0;
        publish();
        if (enabled) placeGhosts();
        else {
          fireVisual.hidden = true;
          fireVisual.classList.remove('active', 'ghost');
        }
      }
    }
  };

  const opts: AddEventListenerOptions = { passive: false };
  stickZone.addEventListener('touchstart', onStickStart, opts);
  fireZone.addEventListener('touchstart', onFireStart, opts);
  layer.addEventListener('touchmove', onMove, opts);
  layer.addEventListener('touchend', onEnd, opts);
  layer.addEventListener('touchcancel', onEnd, opts);
  document.addEventListener('touchmove', onMove, opts);
  document.addEventListener('touchend', onEnd, opts);
  document.addEventListener('touchcancel', onEnd, opts);

  return {
    setEnabled(on: boolean) {
      enabled = on;
      layer.classList.toggle('touch-controls-active', on);
      if (on) {
        clearOtherPort();
        placeGhosts();
      } else {
        stickId = null;
        fireId = null;
        stickMask = 0;
        fireMask = 0;
        setTouchJoy(1, 0);
        setTouchJoy(2, 0);
        stickVisual.hidden = true;
        fireVisual.hidden = true;
      }
    },
    setPlayer(next: 1 | 2) {
      if (next === player) return;
      setTouchJoy(player, 0);
      player = next;
      stickMask = 0;
      fireMask = 0;
      stickId = null;
      fireId = null;
      if (enabled) placeGhosts();
    },
    dispose() {
      this.setEnabled(false);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onEnd);
      document.removeEventListener('touchcancel', onEnd);
      layer.remove();
    },
  };
}
