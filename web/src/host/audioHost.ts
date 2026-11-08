/**
 * Pull SID samples from the WASM ring into an AudioWorklet.
 */

import type { C64Machine } from '../emu/machine';

const workletSource = `
class Pwa64Processor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.offset = 0;
    this.muted = false;
    this.port.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'samples') this.queue.push(m.samples);
      else if (m.type === 'mute') this.muted = !!m.value;
      else if (m.type === 'clear') { this.queue.length = 0; this.offset = 0; }
    };
  }
  process(_inputs, outputs) {
    const out = outputs[0][0];
    if (!out) return true;
    let i = 0;
    while (i < out.length) {
      if (this.muted || this.queue.length === 0) {
        out[i++] = 0;
        continue;
      }
      const cur = this.queue[0];
      out[i++] = cur[this.offset++];
      if (this.offset >= cur.length) {
        this.queue.shift();
        this.offset = 0;
      }
    }
    while (this.queue.length > 6) this.queue.shift();
    return true;
  }
}
registerProcessor('pwa64-processor', Pwa64Processor);
`;

export class AudioHost {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private muted = false;
  private scratch = new Float32Array(2048);
  private machine: C64Machine | null = null;

  attach(machine: C64Machine): void {
    this.machine = machine;
  }

  async start(): Promise<void> {
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    const ctx = new AudioContext({ sampleRate: 44100 });
    const blob = new Blob([workletSource], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    const node = new AudioWorkletNode(ctx, 'pwa64-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    node.connect(ctx.destination);
    this.ctx = ctx;
    this.node = node;
    await ctx.resume();
  }

  /** Call after each emulated frame to drain SID samples. */
  pump(): void {
    if (!this.node || !this.machine || this.muted) return;
    const n = this.machine.readAudio(this.scratch);
    if (n <= 0) return;
    const copy = this.scratch.slice(0, n);
    this.node.port.postMessage({ type: 'samples', samples: copy }, [copy.buffer]);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.node?.port.postMessage({ type: 'mute', value: m });
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }
}
