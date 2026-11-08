import type { AudioHost } from './audioHost';
import type { CanvasHost } from './canvas';
import type { C64Machine } from '../emu/machine';

/** ~50 Hz PAL slice (chips C64 is PAL-timed). */
const FRAME_US = 20_000;

export class FrameLoop {
  private raf = 0;
  private running = false;
  private last = 0;
  private acc = 0;

  constructor(
    private machine: C64Machine,
    private canvas: CanvasHost,
    private audio: AudioHost,
    private onBeforeFrame?: () => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    const tick = (now: number) => {
      if (!this.running) return;
      let dt = now - this.last;
      this.last = now;
      if (dt > 100) dt = 100;
      this.acc += dt;
      // Cap catch-up to 3 frames (~50 Hz PAL)
      let frames = 0;
      while (this.acc >= 20 && frames < 3) {
        this.acc -= 20;
        this.onBeforeFrame?.();
        this.machine.exec(FRAME_US);
        this.audio.pump();
        frames++;
      }
      if (frames > 0) this.canvas.present();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
}
