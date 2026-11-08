/**
 * Software media kinds for the library (VirtualC64 mounts formats natively).
 */

export type MediaKind = 'prg' | 'tap' | 't64' | 'd64' | 'bin' | 'crt' | 'g64';

const ACCEPT_EXT = new Set(['prg', 'bin', 'tap', 't64', 'd64', 'crt', 'g64']);

const D64_35_SIZE = 174848;
const D64_40_SIZE = 196608;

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
  '.prg,.bin,.tap,.t64,.d64,.crt,.g64,application/octet-stream';

/**
 * Size checks for library software — never apply firmware/1541 ROM sizes here.
 * Accepts real-world PRG/D64/T64/CRT/TAP/G64 lengths.
 */
export function assertSoftwareBytes(kind: MediaKind, data: Uint8Array, fileName: string): void {
  const n = data.length;
  if (n < 2) throw new Error(`${fileName}: file too small`);
  switch (kind) {
    case 'prg':
    case 'bin':
      if (n > 1024 * 1024) throw new Error(`${fileName}: PRG too large (${n} bytes)`);
      return;
    case 'd64':
      if (n !== D64_35_SIZE && n !== D64_40_SIZE) {
        throw new Error(
          `${fileName}: not a D64 (got ${n} bytes; need ${D64_35_SIZE} or ${D64_40_SIZE})`,
        );
      }
      return;
    case 'g64':
      if (n < 1024) throw new Error(`${fileName}: G64 too small`);
      if (n > 8 * 1024 * 1024) throw new Error(`${fileName}: G64 too large (${n} bytes)`);
      return;
    case 't64':
      if (n < 64) throw new Error(`${fileName}: T64 too small`);
      if (n > 4 * 1024 * 1024) throw new Error(`${fileName}: T64 too large (${n} bytes)`);
      return;
    case 'tap':
      if (n < 20) throw new Error(`${fileName}: TAP too small`);
      if (n > 16 * 1024 * 1024) throw new Error(`${fileName}: TAP too large (${n} bytes)`);
      return;
    case 'crt':
      if (n < 64) throw new Error(`${fileName}: CRT too small`);
      if (n > 8 * 1024 * 1024) throw new Error(`${fileName}: CRT too large (${n} bytes)`);
      return;
    default:
      return;
  }
}

/* --- D64 directory helpers (optional diagnostics) --- */

const D64_SECTORS_PER_TRACK = [
  21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, 21, // 1–17
  19, 19, 19, 19, 19, 19, 19, // 18–24
  18, 18, 18, 18, 18, 18, // 25–30
  17, 17, 17, 17, 17, // 31–35
] as const;

export type D64DirEntry = {
  name: string;
  fileType: number;
  closed: boolean;
  track: number;
  sector: number;
  blocks: number;
};

function d64TrackOffset(track: number): number {
  let off = 0;
  for (let t = 1; t < track; t++) {
    off += D64_SECTORS_PER_TRACK[t - 1]! * 256;
  }
  return off;
}

function d64SectorOffset(track: number, sector: number): number {
  const max = D64_SECTORS_PER_TRACK[track - 1];
  if (!max || sector < 0 || sector >= max) {
    throw new Error(`D64 sector out of range: ${track}/${sector}`);
  }
  return d64TrackOffset(track) + sector * 256;
}

function petNameToAscii(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (const b of bytes) {
    if (b === 0xa0) break;
    parts.push(b >= 0x20 && b < 0x80 ? String.fromCharCode(b) : '?');
  }
  return parts.join('').trimEnd();
}

/** List directory entries (skips DEL / type 0). */
export function listD64Directory(data: Uint8Array): D64DirEntry[] {
  if (data.length !== D64_35_SIZE && data.length !== D64_40_SIZE) {
    throw new Error(`Unsupported D64 size ${data.length} (need 174848 or 196608)`);
  }
  const out: D64DirEntry[] = [];
  let track = 18;
  let sector = 1;
  const seen = new Set<string>();
  while (track > 0) {
    const key = `${track}/${sector}`;
    if (seen.has(key)) throw new Error('D64 directory chain loop');
    seen.add(key);
    const off = d64SectorOffset(track, sector);
    if (off + 256 > data.length) throw new Error('D64 directory past end of image');
    const nextTrack = data[off]!;
    const nextSector = data[off + 1]!;
    for (let i = 0; i < 8; i++) {
      const e = off + 2 + i * 32;
      const rawType = data[e]!;
      const fileType = rawType & 0x0f;
      if (fileType === 0) continue;
      out.push({
        name: petNameToAscii(data.subarray(e + 3, e + 19)),
        fileType,
        closed: (rawType & 0x80) !== 0,
        track: data[e + 1]!,
        sector: data[e + 2]!,
        blocks: data[e + 28]! | (data[e + 29]! << 8),
      });
    }
    track = nextTrack;
    sector = nextSector;
  }
  return out;
}

/** Follow a 1541 file chain into a contiguous byte stream (includes load address for PRG). */
export function readD64FileChain(
  data: Uint8Array,
  startTrack: number,
  startSector: number,
): Uint8Array {
  const chunks: number[] = [];
  let track = startTrack;
  let sector = startSector;
  const seen = new Set<string>();
  while (track > 0) {
    const key = `${track}/${sector}`;
    if (seen.has(key)) throw new Error('D64 file chain loop');
    seen.add(key);
    const off = d64SectorOffset(track, sector);
    if (off + 256 > data.length) throw new Error('D64 file chain past end of image');
    const nextTrack = data[off]!;
    const nextSector = data[off + 1]!;
    if (nextTrack === 0) {
      const n = nextSector;
      if (n < 1 || n > 254) throw new Error(`D64 last-sector byte count invalid: ${n}`);
      for (let i = 0; i < n; i++) chunks.push(data[off + 2 + i]!);
      break;
    }
    for (let i = 2; i < 256; i++) chunks.push(data[off + i]!);
    track = nextTrack;
    sector = nextSector;
  }
  return Uint8Array.from(chunks);
}

/**
 * Resolve LOAD "*",8,1 semantics: first closed PRG in directory order.
 * Returns a .prg image (2-byte load address + payload).
 * Used when Open ROMs are installed but no 1541 drive ROM is available.
 */
export function extractStarPrgFromD64(data: Uint8Array): {
  fileName: string;
  prg: Uint8Array;
} {
  const entries = listD64Directory(data);
  const hit = entries.find(
    (e) => e.fileType === 2 && e.closed && e.track > 0 && e.name.length > 0,
  );
  if (!hit) throw new Error('D64 has no closed PRG files for LOAD "*",8,1');
  const prg = readD64FileChain(data, hit.track, hit.sector);
  if (prg.length < 2) throw new Error(`D64 PRG "${hit.name}" is empty`);
  return { fileName: hit.name, prg };
}

/**
 * First closed PRG name for LOAD "*",8,1 (directory order).
 * Empty string means use literal "*".
 */
export function firstClosedPrgNameFromD64(data: Uint8Array): string {
  const entries = listD64Directory(data);
  const hit = entries.find(
    (e) => e.fileType === 2 && e.closed && e.track > 0 && e.name.length > 0,
  );
  return hit?.name ?? '';
}
