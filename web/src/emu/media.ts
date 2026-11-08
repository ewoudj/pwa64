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
      // DOS stores used-byte count in the sector link's second byte (1–254).
      // Some cracks use 0 or 255; clamp so we still recover the payload.
      const n = Math.max(0, Math.min(nextSector, 254));
      for (let i = 0; i < n; i++) chunks.push(data[off + 2 + i]!);
      break;
    }
    for (let i = 2; i < 256; i++) chunks.push(data[off + i]!);
    track = nextTrack;
    sector = nextSector;
  }
  return Uint8Array.from(chunks);
}

/** Closed PRG directory entries that can be chain-read. */
function closedPrgEntries(data: Uint8Array): D64DirEntry[] {
  return listD64Directory(data).filter(
    (e) => e.fileType === 2 && e.closed && e.track > 0 && e.name.length > 0,
  );
}

/**
 * Inspect a PRG's leading BASIC stub.
 * Crack/trainer disks often put a clean `SYS xxxx` stub after one or more
 * Remembers/Yeti packers whose "BASIC" continues into binary — those jam
 * under Open ROMs when host-flashloaded. Prefer a stub that ends after one
 * SYS line (next link = 0).
 */
export function inspectPrgBasicStub(prg: Uint8Array): {
  loadAddr: number;
  sysAddr: number | null;
  cleanSysStub: boolean;
} {
  if (prg.length < 6) {
    return { loadAddr: 0, sysAddr: null, cleanSysStub: false };
  }
  const loadAddr = prg[0]! | (prg[1]! << 8);
  // Only treat as BASIC when loaded into the usual program area.
  if (loadAddr < 0x0401 || loadAddr > 0x1000) {
    return { loadAddr, sysAddr: null, cleanSysStub: false };
  }
  let i = 2;
  const link = prg[i]! | (prg[i + 1]! << 8);
  if (link === 0) {
    return { loadAddr, sysAddr: null, cleanSysStub: false };
  }
  i += 4; // skip link + line number
  const bodyStart = i;
  while (i < prg.length && prg[i] !== 0) i++;
  const body = prg.subarray(bodyStart, i);
  let sysAddr: number | null = null;
  for (let k = 0; k < body.length; k++) {
    if (body[k] !== 0x9e) continue; // BASIC token SYS
    k++;
    while (k < body.length && (body[k] === 0x20 || body[k] === 0x28)) k++; // spaces / (
    let digits = '';
    while (k < body.length && body[k]! >= 0x30 && body[k]! <= 0x39) {
      digits += String.fromCharCode(body[k]!);
      k++;
    }
    if (digits) {
      const n = Number.parseInt(digits, 10);
      if (Number.isFinite(n)) sysAddr = n;
    }
    break;
  }
  // After the line's NUL terminator, a 0 link ends the BASIC program.
  let cleanSysStub = false;
  if (sysAddr != null && i + 2 < prg.length) {
    const nextLink = prg[i + 1]! | (prg[i + 2]! << 8);
    cleanSysStub = nextLink === 0 && sysAddr >= 2049 && sysAddr <= 16384;
  }
  return { loadAddr, sysAddr, cleanSysStub };
}

const BOOT_NAME_PENALTY =
  /(hi\s*100|100\s*%|top\s*30|train|docs?|read\s*me|file\s*id|high\s*scores?)/i;

function scoreBootPrg(entry: D64DirEntry, prg: Uint8Array): number {
  const stub = inspectPrgBasicStub(prg);
  let score = 0;
  if (stub.cleanSysStub) score += 1000;
  else if (stub.sysAddr != null && stub.sysAddr >= 2049 && stub.sysAddr <= 16384) {
    score += 100; // has SYS but packed data follows — last resort
  } else {
    score -= 200; // empty / broken stub (RUN is a no-op)
  }
  // Common single-file crack stubs (FBR / Yeti / FLT intros).
  if (stub.sysAddr != null && stub.sysAddr >= 2061 && stub.sysAddr <= 2070) {
    score += 40;
  }
  if (entry.blocks <= 1) score -= 300;
  else score += Math.min(entry.blocks, 200);
  if (BOOT_NAME_PENALTY.test(entry.name)) score -= 250;
  if (/\bintro\b/i.test(entry.name)) score += 30;
  if (stub.loadAddr !== 0x0801 && stub.loadAddr !== 0x0800) score -= 80;
  return score;
}

/** Safe host filename for flashloading an extracted D64 PRG into vc64web. */
export function safePrgFlashName(dirName: string): string {
  const slug = dirName
    .replace(/[^A-Za-z0-9._+-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  return `${slug || 'boot'}.prg`;
}

export type D64BootPick = {
  fileName: string;
  prg: Uint8Array;
  /** Directory name for LOAD "name",8,1 (may differ from "*" when we skip trainers). */
  loadName: string;
  score: number;
  cleanSysStub: boolean;
};

/**
 * Pick the best boot PRG on a D64 for Open-ROMs flashload / targeted LOAD.
 * Prefers a clean one-line BASIC SYS stub over Remembers/Yeti packers that are
 * first in directory order (LOAD "*" semantics) but jam under Open ROMs.
 */
export function pickBootPrgFromD64(data: Uint8Array): D64BootPick {
  const entries = closedPrgEntries(data);
  if (!entries.length) {
    throw new Error('D64 has no closed PRG files for LOAD "*",8,1');
  }
  let best: D64BootPick | null = null;
  for (const entry of entries) {
    let prg: Uint8Array;
    try {
      prg = readD64FileChain(data, entry.track, entry.sector);
    } catch {
      continue;
    }
    if (prg.length < 2) continue;
    const stub = inspectPrgBasicStub(prg);
    const score = scoreBootPrg(entry, prg);
    const pick: D64BootPick = {
      fileName: entry.name,
      prg,
      loadName: entry.name,
      score,
      cleanSysStub: stub.cleanSysStub,
    };
    if (!best || pick.score > best.score) best = pick;
  }
  if (!best) throw new Error('D64 has no readable closed PRG files');
  return best;
}

/**
 * Resolve a bootable PRG from a D64 (Open ROMs path without 1541 ROM).
 * Uses clean-SYS scoring — not raw LOAD "*",8,1 first-file order.
 */
export function extractStarPrgFromD64(data: Uint8Array): {
  fileName: string;
  prg: Uint8Array;
} {
  const pick = pickBootPrgFromD64(data);
  return { fileName: pick.fileName, prg: pick.prg };
}

/**
 * Best boot PRG name for LOAD "name",8,1.
 * Empty string means fall back to literal "*".
 */
export function firstClosedPrgNameFromD64(data: Uint8Array): string {
  try {
    return pickBootPrgFromD64(data).loadName;
  } catch {
    return '';
  }
}
