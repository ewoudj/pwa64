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
  getRomSelection,
  hasFirmware,
  listGames,
  listRomOptions,
  mediaKindOf,
  readFileBytes,
  romOptionLabel,
  saveFloppyRom,
  saveGame,
  saveRomOption,
  selectRomOption,
  slotLabel,
  type RomSlot,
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
const diskRomHint = document.querySelector<HTMLElement>('#disk-rom-hint')!;
const kernalSelect = document.querySelector<HTMLSelectElement>('#kernal-select')!;
const basicSelect = document.querySelector<HTMLSelectElement>('#basic-select')!;
const chargenSelect = document.querySelector<HTMLSelectElement>('#chargen-select')!;
const floppySelect = document.querySelector<HTMLSelectElement>('#floppy-select')!;
const kernalInput = document.querySelector<HTMLInputElement>('#kernal-file')!;
const basicInput = document.querySelector<HTMLInputElement>('#basic-file')!;
const chargenInput = document.querySelector<HTMLInputElement>('#chargen-file')!;
const floppyInput = document.querySelector<HTMLInputElement>('#floppy-file')!;
const addGameFile = document.querySelector<HTMLInputElement>('#add-game-file')!;
const openRomsBtn = document.querySelector<HTMLButtonElement>('#open-roms-btn')!;
const firmwareStatus = document.querySelector<HTMLElement>('#firmware-status')!;

const ROM_SLOTS: RomSlot[] = ['kernal', 'basic', 'chargen', 'floppy'];

const slotSelect: Record<RomSlot, HTMLSelectElement> = {
  kernal: kernalSelect,
  basic: basicSelect,
  chargen: chargenSelect,
  floppy: floppySelect,
};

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

function emptySlotLabel(slot: RomSlot): string {
  return slot === 'floppy' ? 'None (optional)' : `No ${slotLabel(slot)} yet`;
}

async function refreshRomManager(): Promise<void> {
  const selection = await getRomSelection();
  for (const slot of ROM_SLOTS) {
    const select = slotSelect[slot];
    const options = await listRomOptions(slot);
    const activeId = selection[slot];
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = emptySlotLabel(slot);
    if (slot !== 'floppy') placeholder.disabled = true;

    select.replaceChildren(
      placeholder,
      ...options.map((opt) => {
        const el = document.createElement('option');
        el.value = opt.id;
        el.textContent = romOptionLabel(opt);
        return el;
      }),
    );

    if (activeId && options.some((o) => o.id === activeId)) {
      select.value = activeId;
    } else if (options.length === 1 && slot !== 'floppy') {
      select.value = options[0]!.id;
    } else {
      select.value = '';
    }
    select.disabled = false;
  }
}

async function syncReadyState(): Promise<void> {
  const fwOk = await hasFirmware();
  const hasLib = library.length > 0;
  const ready = fwOk && hasLib;

  // ROM manager stays visible after Open ROMs / user firmware install.
  openRomsBtn.hidden = false;

  const fw = fwOk ? await getFirmware() : null;
  const has1541 = !!fw?.floppy?.length;
  const diskNeedsRom = fwOk && needDriveRomHint(has1541);

  setElVisible(diskRomHint, diskNeedsRom);

  if (!fwOk) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Upload your own dumps per slot, or install Open ROMs (LGPL replacements — not Commodore originals).';
  } else if (!hasLib) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Firmware ready. Add software (.prg / .d64 / .t64 / .crt / …) with +, then Start.';
  } else if (diskNeedsRom) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Disk selected — Start flashloads a boot PRG. Optional: upload a 1541 ROM for real drive / multi-file disks.';
  } else {
    firmwareStatus.textContent = '';
  }

  // Enable Start once firmware + at least one software file exist.
  // Open ROMs never ship a 1541 ROM — do not hard-disable Start for disks.
  startBtn.disabled = !ready;
  startBtn.title = !ready
    ? hasLib
      ? 'Install KERNAL, BASIC, and CHARGEN first'
      : 'Add software first'
    : 'Start the selected software';
}

async function refreshLibrary(preferId?: string): Promise<void> {
  library = await listGames();
  refreshGameSelect(preferId);
  await refreshRomManager();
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
      'G64 disks need a 1541 drive ROM. Upload a 16/32 KiB 1541 ROM in ROMs, then Start.',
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

async function onRomSlotUpload(slot: RomSlot, input: HTMLInputElement): Promise<void> {
  const f = input.files?.[0];
  input.value = '';
  if (!f) return;
  try {
    const data = await readFileBytes(f);
    if (slot === 'floppy') {
      const lower = f.name.toLowerCase();
      if (/\.(prg|d64|t64|tap|crt|g64)$/.test(lower)) {
        throw new Error(
          `"${f.name}" looks like software — use the Software + button instead. 1541 ROM must be a .bin/.rom (16384 or 32768 bytes).`,
        );
      }
      await saveFloppyRom(data, f.name);
      firmwareStatus.classList.remove('error');
      firmwareStatus.textContent = `1541 drive ROM saved (${f.name}).`;
    } else {
      await saveRomOption(slot, data, f.name, 'user');
      firmwareStatus.classList.remove('error');
      firmwareStatus.textContent = `${slotLabel(slot)} saved (${f.name}).`;
    }
    await refreshLibrary();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
  }
}

async function onRomSlotSelect(slot: RomSlot): Promise<void> {
  const select = slotSelect[slot];
  const id = select.value || null;
  try {
    await selectRomOption(slot, id);
    firmwareStatus.classList.remove('error');
    if (id) {
      const label = select.selectedOptions[0]?.textContent ?? slotLabel(slot);
      firmwareStatus.textContent = `${slotLabel(slot)} → ${label}`;
    } else if (slot === 'floppy') {
      firmwareStatus.textContent = '1541 ROM cleared for next Start.';
    }
    await syncReadyState();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
    await refreshRomManager();
  }
}

for (const slot of ROM_SLOTS) {
  slotSelect[slot].addEventListener('change', () => void onRomSlotSelect(slot));
}

kernalInput.addEventListener('change', () => void onRomSlotUpload('kernal', kernalInput));
basicInput.addEventListener('change', () => void onRomSlotUpload('basic', basicInput));
chargenInput.addEventListener('change', () => void onRomSlotUpload('chargen', chargenInput));
floppyInput.addEventListener('change', () => void onRomSlotUpload('floppy', floppyInput));

openRomsBtn.addEventListener('click', async () => {
  openRomsBtn.disabled = true;
  firmwareStatus.classList.remove('error');
  firmwareStatus.textContent = 'Fetching MEGA65 Open ROMs…';
  try {
    await installOpenRoms();
    firmwareStatus.textContent =
      'Installed Open ROMs (not Commodore originals). Switch or upload replacements above anytime.';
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
