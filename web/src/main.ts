/**
 * PWA64 — Videopac-style host over self-hosted vc64web (VirtualC64, GPL-3).
 */

import './style.css';
import { C64Machine } from './emu/machine';
import { EmuHost } from './host/emuHost';
import { installViewportGuards, registerServiceWorker } from './host/pwa';
import { installTouchControls } from './host/touchControls';
import { installGamepad } from './host/gamepad';
import {
  bindJoyMachine,
  clearKeyJoy,
  installInput,
  type DesktopInputMode,
} from './host/input';
import { isPhoneOrTablet } from './host/device';
import { installOpenRoms } from './host/openRoms';
import {
  getFirmware,
  getGame,
  hasFirmware,
  listGames,
  mediaKindOf,
  readFileBytes,
  saveFirmware,
  saveFloppyRom,
  saveGame,
  type StoredGame,
} from './host/romStore';
import {
  extractStarPrgFromD64,
  safePrgFlashName,
  SOFTWARE_ACCEPT,
  type MediaKind,
} from './emu/media';

registerServiceWorker();
installViewportGuards();

const touchDevice = isPhoneOrTablet();
if (touchDevice) document.documentElement.classList.add('touch-device');

const PREFS_KEY = 'pwa64.prefs';
type Prefs = { lastGame?: string; joystick?: '1' | '2'; inputMode?: DesktopInputMode };

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? (JSON.parse(raw) as Prefs) : {};
  } catch {
    return {};
  }
}

function savePrefs(patch: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    /* ignore */
  }
}

const app = document.querySelector<HTMLElement>('#app')!;
const emuEl = document.querySelector<HTMLElement>('#emu')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const hud = document.querySelector<HTMLElement>('#hud')!;
const startBtn = document.querySelector<HTMLButtonElement>('#start-btn')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#reset-btn')!;
const inputModeBtn = document.querySelector<HTMLButtonElement>('#input-mode-btn')!;
const gameSelect = document.querySelector<HTMLSelectElement>('#game-select')!;
const joystickSelect = document.querySelector<HTMLSelectElement>('#joystick-select')!;
const setupPanel = document.querySelector<HTMLElement>('#setup-panel')!;
const playControls = document.querySelector<HTMLElement>('#play-controls')!;
const firmwareFields = document.querySelector<HTMLElement>('#firmware-fields')!;
const advancedFirmware = document.querySelector<HTMLDetailsElement>('#advanced-firmware')!;
const diskRomHint = document.querySelector<HTMLElement>('#disk-rom-hint')!;
const kernalInput = document.querySelector<HTMLInputElement>('#kernal-file')!;
const basicInput = document.querySelector<HTMLInputElement>('#basic-file')!;
const chargenInput = document.querySelector<HTMLInputElement>('#chargen-file')!;
const floppyInput = document.querySelector<HTMLInputElement>('#floppy-file')!;
const addGameFile = document.querySelector<HTMLInputElement>('#add-game-file')!;
const openRomsBtn = document.querySelector<HTMLButtonElement>('#open-roms-btn')!;
const firmwareStatus = document.querySelector<HTMLElement>('#firmware-status')!;

const prefs = loadPrefs();
if (prefs.joystick === '1' || prefs.joystick === '2') {
  joystickSelect.value = prefs.joystick;
}

let inputMode: DesktopInputMode =
  prefs.inputMode === 'joystick' || prefs.inputMode === 'keyboard'
    ? prefs.inputMode
    : 'keyboard';

const machine = new C64Machine();
const emuHost = new EmuHost(emuEl);
const touch = installTouchControls(app);

let removeInput: (() => void) | null = null;
let sessionStarted = false;
let library: StoredGame[] = [];
let pendingKernal: Uint8Array | null = null;
let pendingBasic: Uint8Array | null = null;
let pendingChargen: Uint8Array | null = null;

function syncInputModeBtn(): void {
  const label = inputMode === 'keyboard' ? 'Keyboard' : 'Joystick';
  inputModeBtn.textContent = label;
  inputModeBtn.setAttribute('aria-pressed', inputMode === 'joystick' ? 'true' : 'false');
  inputModeBtn.title =
    inputMode === 'keyboard'
      ? 'Keyboard mode — keys go to the C64 (click for joystick)'
      : 'Joystick mode — arrows/fire as stick (click for keyboard)';
}

function applyJoystickChoice(): void {
  touch?.setPlayer(joyPort());
  machine.setJoyPort(joyPort());
  machine.setJoystickType(0);
}

function setInputMode(next: DesktopInputMode): void {
  if (inputMode === next) return;
  inputMode = next;
  clearKeyJoy(machine);
  applyJoystickChoice();
  syncInputModeBtn();
  savePrefs({ inputMode });
  if (sessionStarted && next === 'keyboard') machine.focus();
}

function setElVisible(el: HTMLElement, show: boolean): void {
  el.hidden = !show;
  el.classList.toggle('hidden', !show);
}

function joyPort(): 1 | 2 {
  return joystickSelect.value === '1' ? 1 : 2;
}

function selectedGame(): StoredGame | null {
  const id = gameSelect.value;
  if (!id) return null;
  return library.find((g) => g.id === id) ?? null;
}

function mediaBadge(kind: string): string {
  return kind.toUpperCase();
}

function refreshGameSelect(preferId?: string): void {
  const previous = preferId || gameSelect.value || prefs.lastGame || '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = library.length ? 'Select software…' : 'Add software with +';
  placeholder.disabled = true;
  gameSelect.replaceChildren(
    placeholder,
    ...library.map((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      const kind = mediaKindOf(g);
      opt.textContent = `${g.label} · ${mediaBadge(kind)}`;
      return opt;
    }),
  );
  if (library.length > 0) {
    gameSelect.disabled = false;
    const pick = library.some((g) => g.id === previous) ? previous : library[0]!.id;
    gameSelect.value = pick;
  } else {
    gameSelect.disabled = true;
    gameSelect.value = '';
  }
}

function isDiskKind(kind: string | undefined): boolean {
  return kind === 'd64' || kind === 'g64';
}

function needDriveRomHint(has1541: boolean): boolean {
  const game = selectedGame();
  return !!game && isDiskKind(mediaKindOf(game)) && !has1541;
}

async function syncReadyState(): Promise<void> {
  const fwOk = await hasFirmware();
  const hasLib = library.length > 0;
  const ready = fwOk && hasLib;

  setElVisible(firmwareFields, !fwOk);
  openRomsBtn.hidden = fwOk;
  // One Software picker as soon as firmware is ready (empty library still shows +).
  setElVisible(setupPanel, !fwOk);
  setElVisible(playControls, fwOk);

  const fw = fwOk ? await getFirmware() : null;
  const has1541 = !!fw?.floppy?.length;
  const diskNeedsRom = fwOk && needDriveRomHint(has1541);

  setElVisible(diskRomHint, diskNeedsRom);

  if (!fwOk) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Upload your own dumps, or install Open ROMs (LGPL replacements — not Commodore originals).';
  } else if (!hasLib) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Firmware ready. Add software (.prg / .d64 / .t64 / .crt / …) with +, then Start.';
  } else if (diskNeedsRom) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Disk selected — Start flashloads a boot PRG (clean SYS stub). Optional: Advanced → 1541 ROM for real drive / multi-file disks.';
  } else {
    firmwareStatus.textContent = '';
  }

  // Enable Start once firmware + at least one software file exist.
  // Open ROMs never ship a 1541 ROM — do not hard-disable Start for disks.
  startBtn.disabled = !ready;
  startBtn.title = !ready
    ? hasLib
      ? 'Install firmware first'
      : 'Add software first'
    : 'Start the selected software';
}

async function refreshLibrary(preferId?: string): Promise<void> {
  library = await listGames();
  refreshGameSelect(preferId);
  await syncReadyState();
}

function menuIsOpen(): boolean {
  return !overlay.classList.contains('hidden');
}

function openMenu(): void {
  overlay.classList.remove('hidden');
  overlay.classList.toggle('can-resume', sessionStarted);
  hud.classList.add('hidden');
  if (sessionStarted) machine.pause();
  touch?.setEnabled(false);
}

function resumeFromMenu(): void {
  if (!sessionStarted) return;
  overlay.classList.add('hidden');
  overlay.classList.remove('can-resume');
  hud.classList.remove('hidden');
  machine.resume();
  touch?.setEnabled(true);
  if (!touchDevice && inputMode === 'keyboard') machine.focus();
}

function softReset(): void {
  machine.softReset();
}

function menuConfirm(): void {
  const el = document.activeElement;
  if (el instanceof HTMLButtonElement) {
    el.click();
    return;
  }
  startBtn.click();
}

installGamepad({
  onOpenMenu: () => openMenu(),
  onResume: () => resumeFromMenu(),
  onReset: () => {
    if (sessionStarted && !menuIsOpen()) softReset();
  },
  isMenuOpen: () => menuIsOpen(),
  canResume: () => sessionStarted,
  getSinglePadPlayer: () => joyPort(),
  onMenuConfirm: () => menuConfirm(),
});

if (!touchDevice) {
  resetBtn.classList.add('hidden');
  setElVisible(inputModeBtn, true);
  syncInputModeBtn();
} else {
  setElVisible(inputModeBtn, false);
}

async function tryCommitUserFirmware(): Promise<void> {
  if (!pendingKernal || !pendingBasic || !pendingChargen) return;
  try {
    await saveFirmware({
      kernal: pendingKernal,
      basic: pendingBasic,
      chargen: pendingChargen,
      source: 'user',
      fileNames: {
        kernal: kernalInput.files?.[0]?.name ?? 'kernal',
        basic: basicInput.files?.[0]?.name ?? 'basic',
        chargen: chargenInput.files?.[0]?.name ?? 'chargen',
      },
    });
    pendingKernal = pendingBasic = pendingChargen = null;
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent = 'Firmware saved in this browser.';
    await refreshLibrary();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
  }
}

async function importGames(files: Iterable<File>): Promise<void> {
  const list = [...files];
  if (!list.length) return;
  let lastId = '';
  const errors: string[] = [];
  for (const file of list) {
    try {
      const data = await readFileBytes(file);
      const game = await saveGame(file, data);
      lastId = game.id;
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  await refreshLibrary(lastId || undefined);
  if (lastId) savePrefs({ lastGame: lastId });
  if (errors.length) alert(`Some files could not be added:\n${errors.join('\n')}`);
}

/**
 * Resolve software for boot. .d64 without a 1541 ROM falls back to extracting
 * a boot PRG (prefers a clean BASIC SYS stub over LOAD "*" first-file order).
 */
function softwareForBoot(
  game: StoredGame,
  has1541: boolean,
): { fileName: string; data: Uint8Array; kind: MediaKind } {
  const kind = mediaKindOf(game);
  if (kind === 'd64' && !has1541) {
    const { fileName, prg } = extractStarPrgFromD64(game.data);
    return { fileName: safePrgFlashName(fileName), data: prg, kind: 'prg' };
  }
  if (kind === 'g64' && !has1541) {
    throw new Error(
      'G64 disks need a 1541 drive ROM. Open Advanced, upload a 16/32 KiB 1541 ROM, then Start.',
    );
  }
  return { fileName: game.fileName, data: game.data, kind };
}

async function bootGame(game: StoredGame): Promise<void> {
  const fw = await getFirmware();
  if (!fw) throw new Error('Firmware missing');
  const has1541 = !!fw.floppy?.length;
  let software;
  try {
    software = softwareForBoot(game, has1541);
  } catch (err) {
    if (isDiskKind(mediaKindOf(game)) && !has1541) {
      advancedFirmware.open = true;
      setElVisible(diskRomHint, true);
      floppyInput.focus();
    }
    throw err;
  }
  bindJoyMachine(machine);
  applyJoystickChoice();
  await machine.start({
    container: emuEl,
    firmware: {
      kernal: fw.kernal,
      basic: fw.basic,
      chargen: fw.chargen,
      floppy: fw.floppy,
    },
    software,
    joyPort: joyPort(),
    touchDevice,
    onMenu: () => openMenu(),
  });
  emuHost.layout();
}

async function start(): Promise<void> {
  const id = gameSelect.value;
  if (!id) {
    alert('Add at least one software file (.prg / .d64 / .t64 / .crt / …) with +, then Start.');
    return;
  }
  startBtn.disabled = true;
  try {
    const game = await getGame(id);
    if (!game) throw new Error('Selected software missing');

    await bootGame(game);

    removeInput?.();
    removeInput = installInput(machine, {
      onReset: () => softReset(),
      onMute: () => machine.toggleMute(),
      onMenu: () => openMenu(),
      getJoystickPort: () => joyPort(),
      getInputMode: () => (touchDevice ? 'keyboard' : inputMode),
    });

    savePrefs({ lastGame: id, joystick: joyPort() === 1 ? '1' : '2' });
    sessionStarted = true;
    document.documentElement.classList.add('session-started');
    overlay.classList.add('hidden');
    hud.classList.remove('hidden');
    touch?.setEnabled(true);
    if (!touchDevice && inputMode === 'keyboard') machine.focus();
  } catch (err) {
    console.error(err);
    alert(err instanceof Error ? err.message : String(err));
  } finally {
    await syncReadyState();
  }
}

async function onGameSelectChange(): Promise<void> {
  const id = gameSelect.value;
  if (!id) return;
  savePrefs({ lastGame: id });
  await syncReadyState();
  if (!sessionStarted) return;
  try {
    const game = await getGame(id);
    if (!game) throw new Error('Selected software missing');
    await bootGame(game);
  } catch (err) {
    console.error(err);
    alert(err instanceof Error ? err.message : String(err));
  }
}

kernalInput.addEventListener('change', async () => {
  const f = kernalInput.files?.[0];
  if (!f) return;
  pendingKernal = await readFileBytes(f);
  await tryCommitUserFirmware();
});
basicInput.addEventListener('change', async () => {
  const f = basicInput.files?.[0];
  if (!f) return;
  pendingBasic = await readFileBytes(f);
  await tryCommitUserFirmware();
});
chargenInput.addEventListener('change', async () => {
  const f = chargenInput.files?.[0];
  if (!f) return;
  pendingChargen = await readFileBytes(f);
  await tryCommitUserFirmware();
});
floppyInput.addEventListener('change', async () => {
  const f = floppyInput.files?.[0];
  if (!f) return;
  try {
    const data = await readFileBytes(f);
    // Guard: users often drop a .d64 here by mistake.
    const lower = f.name.toLowerCase();
    if (/\.(prg|d64|t64|tap|crt|g64)$/.test(lower)) {
      throw new Error(
        `"${f.name}" looks like software — use the Software + button instead. 1541 ROM must be a .bin/.rom (16384 or 32768 bytes).`,
      );
    }
    await saveFloppyRom(data, f.name);
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent = `1541 drive ROM saved (${f.name}). Disks can Start.`;
    await refreshLibrary();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
  }
});

openRomsBtn.addEventListener('click', async () => {
  openRomsBtn.disabled = true;
  firmwareStatus.classList.remove('error');
  firmwareStatus.textContent = 'Fetching MEGA65 Open ROMs…';
  try {
    await installOpenRoms();
    firmwareStatus.textContent =
      'Installed Open ROMs (not Commodore originals). Add software with +, then Start.';
    await refreshLibrary();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    openRomsBtn.disabled = false;
  }
});

addGameFile.addEventListener('change', () => {
  void importGames(addGameFile.files ?? []);
  addGameFile.value = '';
});

addGameFile.accept = SOFTWARE_ACCEPT;

startBtn.addEventListener('click', () => void start());
resetBtn.addEventListener('click', () => softReset());
inputModeBtn.addEventListener('click', () => {
  setInputMode(inputMode === 'keyboard' ? 'joystick' : 'keyboard');
});
gameSelect.addEventListener('change', () => void onGameSelectChange());
joystickSelect.addEventListener('change', () => {
  applyJoystickChoice();
  savePrefs({ joystick: joyPort() === 1 ? '1' : '2' });
});

overlay.addEventListener('click', (e) => {
  if (e.target === overlay && sessionStarted) resumeFromMenu();
});

void refreshLibrary(prefs.lastGame);
