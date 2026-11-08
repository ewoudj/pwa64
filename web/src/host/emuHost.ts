/**
 * Letterbox the VirtualC64 iframe inside #app (same geometry rules as the old canvas).
 */

const HUD_BAND_PX = 52;
const ASPECT = 320 / 200; // vc64web wide view ~ C64 visible area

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

export class EmuHost {
  readonly el: HTMLElement;
  private readonly container: HTMLElement;
  private ro: ResizeObserver;

  constructor(el: HTMLElement, container: HTMLElement = el.parentElement!) {
    this.el = el;
    this.container = container;
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(container);
    window.visualViewport?.addEventListener('resize', () => this.layout());
    window.addEventListener('orientationchange', () => this.layout());
    this.layout();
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
    const s = this.el.style;
    s.position = 'absolute';
    s.left = `${left}px`;
    s.top = `${top}px`;
    s.width = `${w}px`;
    s.height = `${h}px`;
    s.right = 'auto';
    s.bottom = 'auto';
    this.container.classList.toggle('layout-wide', wide);
  }
}
