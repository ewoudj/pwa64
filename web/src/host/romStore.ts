/**
 * IndexedDB library: C64 firmware (KERNAL/BASIC/CHARGEN + optional 1541) + software.
 * Multiple ROM options per slot; active selection composes the boot firmware set.
 * Service worker never stores these binaries.
 */

import {
  assertSoftwareBytes,
  isAcceptedSoftwareFile,
  mediaKindFromFileName,
  type MediaKind,
} from '../emu/media';

const DB_NAME = 'pwa64.roms';
/** v3: per-slot ROM options + active selection (switch Open ROMs ↔ user uploads). */
const DB_VERSION = 3;

export type RomSlot = 'kernal' | 'basic' | 'chargen' | 'floppy';

export type RomOption = {
  id: string;
  slot: RomSlot;
  fileName: string;
  source: 'user' | 'open-roms';
  data: Uint8Array;
  addedAt: number;
};

export type RomSelection = {
  id: 'selection';
  kernal: string | null;
  basic: string | null;
  chargen: string | null;
  floppy: string | null;
};

/** Composed active firmware — same shape consumers already expect. */
export type FirmwareRecord = {
  id: 'firmware';
  kernal: Uint8Array;
  basic: Uint8Array;
  chargen: Uint8Array;
  /** 1541 DOS ROM (typically 16 KiB). Required for .d64. */
  floppy?: Uint8Array | null;
  source: 'user' | 'open-roms' | 'mixed';
  fileNames: {
    kernal: string;
    basic: string;
    chargen: string;
    floppy?: string;
  };
  addedAt: number;
};

/** Legacy v1/v2 single-blob firmware row (migrated on upgrade). */
type LegacyFirmwareRow = {
  id: 'firmware';
  kernal: Uint8Array | ArrayBuffer;
  basic: Uint8Array | ArrayBuffer;
  chargen: Uint8Array | ArrayBuffer;
  floppy?: Uint8Array | ArrayBuffer | null;
  source: 'user' | 'open-roms';
  fileNames: {
    kernal: string;
    basic: string;
    chargen: string;
    floppy?: string;
  };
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

const SLOT_SIZE: Record<RomSlot, number | number[]> = {
  kernal: 8192,
  basic: 8192,
  chargen: 4096,
  floppy: [16384, 32768],
};

const EMPTY_SELECTION: RomSelection = {
  id: 'selection',
  kernal: null,
  basic: null,
  chargen: null,
  floppy: null,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const tx = req.transaction!;
      if (!db.objectStoreNames.contains('firmware')) {
        db.createObjectStore('firmware', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('games')) {
        const games = db.createObjectStore('games', { keyPath: 'id' });
        games.createIndex('byLabel', 'label', { unique: false });
      }
      if (!db.objectStoreNames.contains('romOptions')) {
        const roms = db.createObjectStore('romOptions', { keyPath: 'id' });
        roms.createIndex('bySlot', 'slot', { unique: false });
      }
      if (!db.objectStoreNames.contains('romSelection')) {
        db.createObjectStore('romSelection', { keyPath: 'id' });
      }

      // Migrate legacy single firmware blob → per-slot options (once).
      if (ev.oldVersion < 3) {
        const fwStore = tx.objectStore('firmware');
        const getReq = fwStore.get('firmware');
        getReq.onsuccess = () => {
          const legacy = getReq.result as LegacyFirmwareRow | undefined;
          if (!legacy) return;
          const romStore = tx.objectStore('romOptions');
          const selStore = tx.objectStore('romSelection');
          const selection: RomSelection = { ...EMPTY_SELECTION };
          const addedAt = legacy.addedAt || Date.now();
          const source = legacy.source === 'open-roms' ? 'open-roms' : 'user';

          const putPart = (
            slot: Exclude<RomSlot, 'floppy'>,
            data: Uint8Array | ArrayBuffer,
            fileName: string,
          ) => {
            const id = crypto.randomUUID();
            romStore.put({
              id,
              slot,
              fileName,
              source,
              data: asBytes(data),
              addedAt,
            } satisfies RomOption);
            selection[slot] = id;
          };

          putPart('kernal', legacy.kernal, legacy.fileNames?.kernal ?? 'kernal');
          putPart('basic', legacy.basic, legacy.fileNames?.basic ?? 'basic');
          putPart('chargen', legacy.chargen, legacy.fileNames?.chargen ?? 'chargen');
          if (legacy.floppy) {
            const id = crypto.randomUUID();
            romStore.put({
              id,
              slot: 'floppy',
              fileName: legacy.fileNames?.floppy ?? '1541',
              source: 'user',
              data: asBytes(legacy.floppy),
              addedAt,
            } satisfies RomOption);
            selection.floppy = id;
          }
          selStore.put(selection);
          fwStore.delete('firmware');
        };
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

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export function labelFromFileName(name: string): string {
  const base = name
    .replace(/^.*[/\\]/, '')
    .replace(/\.(prg|bin|rom|tap|t64|d64|crt|g64)$/i, '');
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

export function assertFloppySize(floppy: Uint8Array): void {
  // VirtualC64 accepts 16 KiB 1541 ROM (and some variants).
  if (floppy.length !== 16384 && floppy.length !== 32768) {
    throw new Error(`1541/floppy ROM must be 16384 or 32768 bytes (got ${floppy.length})`);
  }
}

export function assertRomSlotSize(slot: RomSlot, data: Uint8Array): void {
  const expected = SLOT_SIZE[slot];
  if (Array.isArray(expected)) {
    if (!expected.includes(data.length)) {
      throw new Error(
        `${slotLabel(slot)} must be ${expected.join(' or ')} bytes (got ${data.length})`,
      );
    }
    return;
  }
  if (data.length !== expected) {
    throw new Error(`${slotLabel(slot)} must be ${expected} bytes (got ${data.length})`);
  }
}

export function slotLabel(slot: RomSlot): string {
  switch (slot) {
    case 'kernal':
      return 'KERNAL';
    case 'basic':
      return 'BASIC';
    case 'chargen':
      return 'CHARGEN';
    case 'floppy':
      return '1541';
  }
}

export function romOptionLabel(opt: Pick<RomOption, 'fileName' | 'source'>): string {
  const tag = opt.source === 'open-roms' ? 'Open ROMs' : 'Uploaded';
  return `${opt.fileName} · ${tag}`;
}

export async function getRomSelection(): Promise<RomSelection> {
  return withDb(async (db) => {
    const tx = db.transaction('romSelection', 'readonly');
    const row = (await idbReq(tx.objectStore('romSelection').get('selection'))) as
      | RomSelection
      | undefined;
    return row ? { ...EMPTY_SELECTION, ...row, id: 'selection' } : { ...EMPTY_SELECTION };
  });
}

async function putRomSelection(selection: RomSelection): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction('romSelection', 'readwrite');
    await idbReq(tx.objectStore('romSelection').put(selection));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('ROM selection save failed'));
    });
  });
}

export async function listRomOptions(slot?: RomSlot): Promise<RomOption[]> {
  return withDb(async (db) => {
    const tx = db.transaction('romOptions', 'readonly');
    const store = tx.objectStore('romOptions');
    const rows = slot
      ? ((await idbReq(store.index('bySlot').getAll(slot))) as RomOption[])
      : ((await idbReq(store.getAll())) as RomOption[]);
    return rows
      .map((r) => ({ ...r, data: asBytes(r.data) }))
      .sort((a, b) => {
        if (a.source !== b.source) return a.source === 'open-roms' ? -1 : 1;
        return a.fileName.localeCompare(b.fileName, undefined, { sensitivity: 'base' });
      });
  });
}

export async function getRomOption(id: string): Promise<RomOption | null> {
  return withDb(async (db) => {
    const tx = db.transaction('romOptions', 'readonly');
    const row = (await idbReq(tx.objectStore('romOptions').get(id))) as RomOption | undefined;
    if (!row) return null;
    return { ...row, data: asBytes(row.data) };
  });
}

/** Save a ROM into a slot and select it. Replaces same source+fileName if present. */
export async function saveRomOption(
  slot: RomSlot,
  data: Uint8Array,
  fileName: string,
  source: 'user' | 'open-roms' = 'user',
): Promise<RomOption> {
  assertRomSlotSize(slot, data);
  const existing = await listRomOptions(slot);
  const match = existing.find((o) => o.source === source && o.fileName === fileName);
  const option: RomOption = {
    id: match?.id ?? crypto.randomUUID(),
    slot,
    fileName,
    source,
    data,
    addedAt: Date.now(),
  };
  await withDb(async (db) => {
    const tx = db.transaction(['romOptions', 'romSelection'], 'readwrite');
    await idbReq(tx.objectStore('romOptions').put(option));
    const sel =
      ((await idbReq(tx.objectStore('romSelection').get('selection'))) as RomSelection | undefined) ??
      { ...EMPTY_SELECTION };
    sel[slot] = option.id;
    await idbReq(tx.objectStore('romSelection').put(sel));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('ROM save failed'));
    });
  });
  return option;
}

export async function selectRomOption(slot: RomSlot, optionId: string | null): Promise<void> {
  if (optionId) {
    const opt = await getRomOption(optionId);
    if (!opt) throw new Error('ROM option missing');
    if (opt.slot !== slot) throw new Error(`ROM option is not a ${slotLabel(slot)}`);
  }
  const selection = await getRomSelection();
  selection[slot] = optionId;
  await putRomSelection(selection);
}

export async function hasFirmware(): Promise<boolean> {
  const fw = await getFirmware();
  return fw !== null;
}

export async function getFirmware(): Promise<FirmwareRecord | null> {
  const selection = await getRomSelection();
  if (!selection.kernal || !selection.basic || !selection.chargen) return null;

  const [kernal, basic, chargen, floppy] = await Promise.all([
    getRomOption(selection.kernal),
    getRomOption(selection.basic),
    getRomOption(selection.chargen),
    selection.floppy ? getRomOption(selection.floppy) : Promise.resolve(null),
  ]);
  if (!kernal || !basic || !chargen) return null;

  const sources = new Set([kernal.source, basic.source, chargen.source]);
  const source: FirmwareRecord['source'] =
    sources.size === 1 ? ([...sources][0] as 'user' | 'open-roms') : 'mixed';

  return {
    id: 'firmware',
    kernal: kernal.data,
    basic: basic.data,
    chargen: chargen.data,
    floppy: floppy?.data ?? null,
    source,
    fileNames: {
      kernal: kernal.fileName,
      basic: basic.fileName,
      chargen: chargen.fileName,
      floppy: floppy?.fileName,
    },
    addedAt: Math.max(kernal.addedAt, basic.addedAt, chargen.addedAt, floppy?.addedAt ?? 0),
  };
}

/** Install/replace a full KERNAL+BASIC+CHARGEN set (Open ROMs or manual triad). */
export async function saveFirmware(
  parts: {
    kernal: Uint8Array;
    basic: Uint8Array;
    chargen: Uint8Array;
    floppy?: Uint8Array | null;
    source: 'user' | 'open-roms';
    fileNames: FirmwareRecord['fileNames'];
  },
): Promise<void> {
  assertFirmwareSizes(parts.kernal, parts.basic, parts.chargen);
  if (parts.floppy?.length) assertFloppySize(parts.floppy);

  await saveRomOption('kernal', parts.kernal, parts.fileNames.kernal, parts.source);
  await saveRomOption('basic', parts.basic, parts.fileNames.basic, parts.source);
  await saveRomOption('chargen', parts.chargen, parts.fileNames.chargen, parts.source);

  if (parts.floppy?.length) {
    await saveRomOption(
      'floppy',
      parts.floppy,
      parts.fileNames.floppy ?? '1541',
      'user',
    );
  }
}

/** Patch only the floppy ROM onto existing firmware. */
export async function saveFloppyRom(floppy: Uint8Array, fileName: string): Promise<void> {
  assertFloppySize(floppy);
  if (!(await hasFirmware())) {
    throw new Error('Install KERNAL/BASIC/CHARGEN before adding a 1541 ROM');
  }
  await saveRomOption('floppy', floppy, fileName, 'user');
}

export async function listGames(): Promise<StoredGame[]> {
  return withDb(async (db) => {
    const tx = db.transaction('games', 'readonly');
    const rows = (await idbReq(tx.objectStore('games').getAll())) as StoredGame[];
    return rows
      .map((g) => ({
        ...g,
        data: asBytes(g.data),
        kind: mediaKindOf(g),
      }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  });
}

export async function getGame(id: string): Promise<StoredGame | null> {
  return withDb(async (db) => {
    const tx = db.transaction('games', 'readonly');
    const row = (await idbReq(tx.objectStore('games').get(id))) as StoredGame | undefined;
    if (!row) return null;
    return { ...row, data: asBytes(row.data), kind: mediaKindOf(row) };
  });
}

export async function saveGame(file: File, data: Uint8Array, label?: string): Promise<StoredGame> {
  if (!isAcceptedSoftwareFile(file.name)) {
    throw new Error('Unsupported type (use .prg, .bin, .tap, .t64, .d64, .crt, or .g64)');
  }
  const kind = mediaKindFromFileName(file.name)!;
  // Software sizes only — never firmware/1541 ROM length checks.
  assertSoftwareBytes(kind, data, file.name);
  const game: StoredGame = {
    id: crypto.randomUUID(),
    label: (label ?? labelFromFileName(file.name)).trim() || labelFromFileName(file.name),
    fileName: file.name,
    kind,
    data,
    addedAt: Date.now(),
  };
  await withDb(async (db) => {
    const tx = db.transaction('games', 'readwrite');
    await idbReq(tx.objectStore('games').put(game));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Game save failed'));
    });
  });
  return game;
}
