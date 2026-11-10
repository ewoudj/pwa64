/**
 * Optional MEGA65 Open ROMs installer (LGPL replacements — not Commodore originals).
 *
 * Fetched from raw.githubusercontent.com master/bin:
 *   kernal_generic.rom  → KERNAL  (8 KiB)
 *   basic_generic.rom   → BASIC   (8 KiB)
 *   chargen_openroms.rom → CHARGEN (4 KiB)
 *
 * Open ROMs do not ship a 1541 drive ROM — disks need a user-uploaded 1541 ROM.
 * Matched generic pair per upstream guidance; do not mix with Ultimate64 sets.
 * Install adds/selects Open ROM options without removing user uploads.
 */

import { assertFirmwareSizes, saveFirmware } from './romStore';

const RAW_BASE =
  'https://raw.githubusercontent.com/MEGA65/open-roms/master/bin';

export const OPEN_ROM_FILES = {
  kernal: 'kernal_generic.rom',
  basic: 'basic_generic.rom',
  chargen: 'chargen_openroms.rom',
} as const;

async function fetchRom(name: string): Promise<Uint8Array> {
  const res = await fetch(`${RAW_BASE}/${name}`);
  if (!res.ok) throw new Error(`Failed to fetch ${name}: HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function installOpenRoms(): Promise<void> {
  const [kernal, basic, chargen] = await Promise.all([
    fetchRom(OPEN_ROM_FILES.kernal),
    fetchRom(OPEN_ROM_FILES.basic),
    fetchRom(OPEN_ROM_FILES.chargen),
  ]);
  assertFirmwareSizes(kernal, basic, chargen);
  // Do not pass floppy — keeps any previously selected 1541 ROM.
  await saveFirmware({
    kernal,
    basic,
    chargen,
    source: 'open-roms',
    fileNames: {
      kernal: OPEN_ROM_FILES.kernal,
      basic: OPEN_ROM_FILES.basic,
      chargen: OPEN_ROM_FILES.chargen,
    },
  });
}
