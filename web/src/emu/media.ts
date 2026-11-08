/**
 * Software media kinds + T64 → TAP (C64-TAPE-RAW v1) conversion for chips c1530.
 *
 * chips c1530 only accepts pulse TAP images (signature C64-TAPE-RAW, version 1).
 * T64 is a directory container; we encode the first normal file as a ROM-loader TAP.
 */

export type MediaKind = 'prg' | 'tap' | 't64' | 'd64' | 'bin';

const ACCEPT_EXT = new Set(['prg', 'bin', 'tap', 't64', 'd64']);

export function extensionOf(fileName: string): string {
  const m = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m?.[1] ?? '';
}

export function mediaKindFromFileName(fileName: string): MediaKind | null {
  const ext = extensionOf(fileName);
  if (!ACCEPT_EXT.has(ext)) return null;
  return ext as MediaKind;
}

export function isAcceptedSoftwareFile(fileName: string): boolean {
  return mediaKindFromFileName(fileName) !== null;
}

/** File input accept attribute for the software library. */
export const SOFTWARE_ACCEPT =
  '.prg,.bin,.tap,.t64,.d64,application/octet-stream';

const TAP_SHORT = 0x30;
const TAP_MEDIUM = 0x42;
const TAP_LONG = 0x56;

function u16le(view: DataView, offset: number): number {
  return view.getUint16(offset, true);
}

function u32le(view: DataView, offset: number): number {
  return view.getUint32(offset, true);
}

type T64Entry = {
  start: number;
  end: number;
  offset: number;
  name: string;
};

/** Parse T64 directory; return first normal tape file entry + payload bounds. */
export function parseT64(data: Uint8Array): { entry: T64Entry; payload: Uint8Array } {
  if (data.length < 0x40) throw new Error('T64 too small');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const maxEntries = u16le(view, 0x22);
  const usedEntries = u16le(view, 0x24);
  const count = Math.min(maxEntries || usedEntries || 1, usedEntries || maxEntries || 1);
  const dirStart = 0x40;
  for (let i = 0; i < count; i++) {
    const base = dirStart + i * 32;
    if (base + 32 > data.length) break;
    const c64sType = data[base]!;
    if (c64sType !== 1) continue; // 1 = normal tape file
    const start = u16le(view, base + 2);
    const end = u16le(view, base + 4);
    const offset = u32le(view, base + 8);
    if (end <= start) continue;
    const len = end - start;
    if (offset + len > data.length) {
      throw new Error('T64 entry points past end of file');
    }
    const nameBytes = data.subarray(base + 16, base + 32);
    const name = Array.from(nameBytes)
      .map((c) => (c >= 0x20 && c < 0x80 ? String.fromCharCode(c) : ' '))
      .join('')
      .replace(/\s+$/g, '');
    return {
      entry: { start, end, offset, name: name || 'PROGRAM' },
      payload: data.subarray(offset, offset + len),
    };
  }
  throw new Error('T64 has no normal tape file entries');
}

class TapBuilder {
  private pulses: number[] = [];

  private pulse(v: number): void {
    this.pulses.push(v & 0xff);
  }

  sync(n: number): void {
    for (let i = 0; i < n; i++) this.pulse(TAP_SHORT);
  }

  private bit(value: number): void {
    if (value) {
      this.pulse(TAP_MEDIUM);
      this.pulse(TAP_SHORT);
    } else {
      this.pulse(TAP_SHORT);
      this.pulse(TAP_MEDIUM);
    }
  }

  byte(value: number): void {
    this.pulse(TAP_LONG);
    this.pulse(TAP_MEDIUM);
    let parity = true;
    let v = value & 0xff;
    for (let i = 0; i < 8; i++) {
      const bit = v & 1;
      this.bit(bit);
      if (bit) parity = !parity;
      v >>= 1;
    }
    this.bit(parity ? 1 : 0);
  }

  /** Write one CBM data/header block (two copies with countdown). */
  block(bytes: Uint8Array): void {
    for (let repeat = 0; repeat < 2; repeat++) {
      for (let i = 9; i > 0; i--) {
        this.byte(repeat ? i : i + 0x80);
      }
      let checksum = 0;
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i]!;
        this.byte(b);
        checksum ^= b;
      }
      this.byte(checksum);
      this.pulse(TAP_LONG);
      this.sync(60);
    }
  }

  toTap(): Uint8Array {
    const body = new Uint8Array(this.pulses);
    const out = new Uint8Array(20 + body.length);
    const sig = 'C64-TAPE-RAW';
    for (let i = 0; i < 12; i++) out[i] = sig.charCodeAt(i);
    out[12] = 1; // version 1 (required by chips c1530)
    out[13] = 0;
    out[14] = 0;
    out[15] = 0;
    const size = body.length;
    out[16] = size & 0xff;
    out[17] = (size >> 8) & 0xff;
    out[18] = (size >> 16) & 0xff;
    out[19] = (size >> 24) & 0xff;
    out.set(body, 20);
    return out;
  }
}

function petName16(name: string): Uint8Array {
  const out = new Uint8Array(16);
  out.fill(0x20);
  const upper = name.toUpperCase().slice(0, 16);
  for (let i = 0; i < upper.length; i++) {
    const c = upper.charCodeAt(i);
    out[i] = c >= 0x20 && c < 0x80 ? c : 0x20;
  }
  return out;
}

/** Encode a memory image (start..end) as a ROM-loader TAP v1. */
export function prgPayloadToTap(
  start: number,
  payload: Uint8Array,
  fileName: string,
): Uint8Array {
  const end = (start + payload.length) & 0xffff;
  const header = new Uint8Array(192);
  // type 1 = BASIC relocatable when load addr is $0801, else non-relocatable
  header[0] = start === 0x0801 ? 1 : 3;
  header.set(petName16(fileName), 1);
  header[17] = start & 0xff;
  header[18] = (start >> 8) & 0xff;
  header[19] = end & 0xff;
  header[20] = (end >> 8) & 0xff;

  const tap = new TapBuilder();
  tap.sync(1500);
  tap.block(header);
  tap.sync(1500);
  tap.block(payload);
  tap.sync(200);
  return tap.toTap();
}

/** Convert T64 container → TAP v1 for c64_insert_tape. */
export function t64ToTap(data: Uint8Array): Uint8Array {
  const { entry, payload } = parseT64(data);
  return prgPayloadToTap(entry.start, payload, entry.name);
}

/** Ensure raw bytes are a chips-compatible TAP, or throw. */
export function asTapImage(data: Uint8Array, fileName: string): Uint8Array {
  const kind = mediaKindFromFileName(fileName);
  if (kind === 'tap') {
    if (data.length < 20) throw new Error('TAP too small');
    const sig = String.fromCharCode(...data.subarray(0, 12));
    if (sig !== 'C64-TAPE-RAW') throw new Error('Not a C64-TAPE-RAW image');
    if (data[12] !== 1) {
      // chips c1530 only accepts version 1; rewrite header version when body is ok
      const out = new Uint8Array(data);
      out[12] = 1;
      return out;
    }
    return data;
  }
  if (kind === 't64') return t64ToTap(data);
  throw new Error(`Not a tape image: ${fileName}`);
}
