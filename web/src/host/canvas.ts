/**
 * Letterbox chips framebuffer → canvas.
 * Portrait: reserve HUD band. Landscape: flush-top (HUD overlays picture).
 */

import type { C64Machine } from '../emu/machine';

const HUD_BAND_PX = 52;
const ASPECT = 392 / 272;

function readSafeInset(side: 'top' | 'right' | 'bottom' | 'left'): number {
  const probe = document.createElement('div');
  probe.style.cssText = [
    'position:absolute',
    'visibility:hidden',
    'pointer-events:none',
    `padding-${side}:env(safe-area-inset-${side},0px)`,
  ].join(';');
  document.documentElement.appendChild(probe);
  const value = parseFloat(getComputedStyle(probe).getPropertyValue(`padding-${side}`)) || 0;
  probe.remove();
  return value;
}

export class CanvasHost {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private imageData: ImageData | null = null;
  private readonly container: HTMLElement;
  private ro: ResizeObserver;
  private machine: C64Machine | null = null;
  private viewW = 392;
  private viewH = 272;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement = canvas.parentElement!) {
    this.canvas = canvas;
    this.container = container;
    canvas.width = this.viewW;
    canvas.height = this.viewH;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;

    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(container);
    window.visualViewport?.addEventListener('resize', () => this.layout());
    window.addEventListener('orientationchange', () => this.layout());
    this.layout();
  }

  attach(machine: C64Machine): void {
    this.machine = machine;
  }

  layout(): void {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    if (cw <= 0 || ch <= 0) return;

    const safeTop = readSafeInset('top');
    const safeBottom = readSafeInset('bottom');
    const wide = cw > ch;
    const topInset = wide ? 0 : safeTop + HUD_BAND_PX;
    const bottomInset = wide ? Math.max(safeBottom, 4) : Math.max(safeBottom, 12);
    const availW = cw;
    const availH = Math.max(1, ch - topInset - bottomInset);

    let w: number;
    let h: number;
    if (availW / availH > ASPECT) {
      h = availH;
      w = h * ASPECT;
    } else {
      w = availW;
      h = w / ASPECT;
    }

    const left = (cw - w) / 2;
    const top = topInset;
    const s = this.canvas.style;
    s.position = 'absolute';
    s.left = `${left}px`;
    s.top = `${top}px`;
    s.width = `${w}px`;
    s.height = `${h}px`;
    s.right = 'auto';
    s.bottom = 'auto';
    this.container.classList.toggle('layout-wide', wide);
  }

  present(): void {
    if (!this.machine) return;
    const info = this.machine.frameInfo();
    if (!info.fbPtr || !info.palPtr) return;

    if (this.viewW !== info.sw || this.viewH !== info.sh || !this.imageData) {
      this.viewW = info.sw;
      this.viewH = info.sh;
      this.canvas.width = this.viewW;
      this.canvas.height = this.viewH;
      this.imageData = this.ctx.createImageData(this.viewW, this.viewH);
    }

    const fb = this.machine.heapU8;
    const pal = new Uint32Array(
      this.machine.heapU32.buffer,
      info.palPtr,
      256,
    );
    const out = this.imageData!.data;
    const stride = info.fbW;
    let di = 0;
    for (let y = 0; y < info.sh; y++) {
      const row = info.fbPtr + (info.sy + y) * stride + info.sx;
      for (let x = 0; x < info.sw; x++) {
        const c = pal[fb[row + x]!]!;
        out[di++] = c & 0xff;
        out[di++] = (c >> 8) & 0xff;
        out[di++] = (c >> 16) & 0xff;
        out[di++] = 255;
      }
    }
    this.ctx.putImageData(this.imageData!, 0, 0);
  }
}
