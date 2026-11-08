/**
 * IndexedDB library: C64 firmware (KERNAL/BASIC/CHARGEN) + user software
 * (.prg / .bin / .tap / .t64 / .d64). Service worker never stores these binaries.
 */

import {
  isAcceptedSoftwareFile,
  mediaKindFromFileName,
  type MediaKind,
} from '../emu/media';

const DB_NAME = 'pwa64.roms';
const DB_VERSION = 1;

export type FirmwareRecord = {
  id: 'firmware';
  kernal: Uint8Array;
  basic: Uint8Array;
  chargen: Uint8Array;
  source: 'user' | 'open-roms';
  fileNames: { kernal: string; basic: string; chargen: string };
  addedAt: number;
};

export type StoredGame = {
  id: string;
  label: string;
  fileName: string;
  /** Derived from fileName; older records may omit — use mediaKindOf(). */
  kind?: MediaKind;
  data: Uint8Array;
  addedAt: number;
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('firmware')) {
        db.createObjectStore('firmware', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('games')) {
        const games = db.createObjectStore('games', { keyPath: 'id' });
        games.createIndex('byLabel', 'label', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function asBytes(data: Uint8Array | ArrayBuffer): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export function labelFromFileName(name: string): string {
  const base = name.replace(/^.*[/\\]/, '').replace(/\.(prg|bin|rom|tap|t64|d64)$/i, '');
  const short = base.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  return short || base || 'Program';
}

export function mediaKindOf(game: Pick<StoredGame, 'fileName' | 'kind'>): MediaKind {
  if (game.kind) return game.kind;
  return mediaKindFromFileName(game.fileName) ?? 'prg';
}

export function assertFirmwareSizes(k: Uint8Array, b: Uint8Array, c: Uint8Array): void {
  if (k.length !== 8192) throw new Error(`KERNAL must be 8192 bytes (got ${k.length})`);
  if (b.length !== 8192) throw new Error(`BASIC must be 8192 bytes (got ${b.length})`);
  if (c.length !== 4096) throw new Error(`CHARGEN must be 4096 bytes (got ${c.length})`);
}

export async function hasFirmware(): Promise<boolean> {
  return (await getFirmware()) !== null;
}

export async function getFirmware(): Promise<FirmwareRecord | null> {
  const db = await openDb();
  try {
    const tx = db.transaction('firmware', 'readonly');
    const row = (await idbReq(tx.objectStore('firmware').get('firmware'))) as
      | FirmwareRecord
      | undefined;
    if (!row) return null;
    return {
      ...row,
      kernal: asBytes(row.kernal),
      basic: asBytes(row.basic),
      chargen: asBytes(row.chargen),
    };
  } finally {
    db.close();
  }
}

export async function saveFirmware(
  parts: {
    kernal: Uint8Array;
    basic: Uint8Array;
    chargen: Uint8Array;
    source: 'user' | 'open-roms';
    fileNames: FirmwareRecord['fileNames'];
  },
): Promise<void> {
  assertFirmwareSizes(parts.kernal, parts.basic, parts.chargen);
  const rec: FirmwareRecord = {
    id: 'firmware',
    kernal: parts.kernal,
    basic: parts.basic,
    chargen: parts.chargen,
    source: parts.source,
    fileNames: parts.fileNames,
    addedAt: Date.now(),
  };
  const db = await openDb();
  try {
    const tx = db.transaction('firmware', 'readwrite');
    await idbReq(tx.objectStore('firmware').put(rec));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Firmware save failed'));
    });
  } finally {
    db.close();
  }
}

export async function listGames(): Promise<StoredGame[]> {
  const db = await openDb();
  try {
    const tx = db.transaction('games', 'readonly');
    const rows = (await idbReq(tx.objectStore('games').getAll())) as StoredGame[];
    return rows
      .map((g) => ({
        ...g,
        data: asBytes(g.data),
        kind: mediaKindOf(g),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  } finally {
    db.close();
  }
}

export async function getGame(id: string): Promise<StoredGame | null> {
  const db = await openDb();
  try {
    const tx = db.transaction('games', 'readonly');
    const row = (await idbReq(tx.objectStore('games').get(id))) as StoredGame | undefined;
    if (!row) return null;
    return { ...row, data: asBytes(row.data), kind: mediaKindOf(row) };
  } finally {
    db.close();
  }
}

export async function saveGame(file: File, data: Uint8Array, label?: string): Promise<StoredGame> {
  if (!isAcceptedSoftwareFile(file.name)) {
    throw new Error('Unsupported type (use .prg, .bin, .tap, .t64, or .d64)');
  }
  if (data.length < 2) throw new Error('File too small');
  const kind = mediaKindFromFileName(file.name)!;
  const game: StoredGame = {
    id: crypto.randomUUID(),
    label: (label ?? labelFromFileName(file.name)).trim() || labelFromFileName(file.name),
    fileName: file.name,
    kind,
    data,
    addedAt: Date.now(),
  };
  const db = await openDb();
  try {
    const tx = db.transaction('games', 'readwrite');
    await idbReq(tx.objectStore('games').put(game));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Game save failed'));
    });
    return game;
  } finally {
    db.close();
  }
}
