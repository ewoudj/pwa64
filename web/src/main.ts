/**
 * PWA64 — UI wiring (Videopac-style host over floooh/chips WASM).
 */

import './style.css';
import { C64Machine, JOY_TYPE } from './emu/machine';
import { CanvasHost } from './host/canvas';
import { AudioHost } from './host/audioHost';
import { FrameLoop } from './host/frameLoop';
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
  saveGame,
  type StoredGame,
} from './host/romStore';
import { SOFTWARE_ACCEPT } from './emu/media';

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
const canvas = document.querySelector<HTMLCanvasElement>('#screen')!;
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const hud = document.querySelector<HTMLElement>('#hud')!;
const startBtn = document.querySelector<HTMLButtonElement>('#start-btn')!;
const menuBtn = document.querySelector<HTMLButtonElement>('#menu-btn')!;
const resetBtn = document.querySelector<HTMLButtonElement>('#reset-btn')!;
const inputModeBtn = document.querySelector<HTMLButtonElement>('#input-mode-btn')!;
const gameSelect = document.querySelector<HTMLSelectElement>('#game-select')!;
const joystickSelect = document.querySelector<HTMLSelectElement>('#joystick-select')!;
const setupPanel = document.querySelector<HTMLElement>('#setup-panel')!;
const playControls = document.querySelector<HTMLElement>('#play-controls')!;
const firmwareFields = document.querySelector<HTMLElement>('#firmware-fields')!;
const setupGameField = document.querySelector<HTMLElement>('#setup-game-field')!;
const kernalInput = document.querySelector<HTMLInputElement>('#kernal-file')!;
const basicInput = document.querySelector<HTMLInputElement>('#basic-file')!;
const chargenInput = document.querySelector<HTMLInputElement>('#chargen-file')!;
const setupGameFile = document.querySelector<HTMLInputElement>('#setup-game-file')!;
const addGameFile = document.querySelector<HTMLInputElement>('#add-game-file')!;
const openRomsBtn = document.querySelector<HTMLButtonElement>('#open-roms-btn')!;
const firmwareStatus = document.querySelector<HTMLElement>('#firmware-status')!;

const prefs = loadPrefs();
if (prefs.joystick === '1' || prefs.joystick === '2') {
  joystickSelect.value = prefs.joystick;
}

/** Desktop-only: keyboard (C64 keys) vs joystick (arrows/fire as stick). */
let inputMode: DesktopInputMode =
  prefs.inputMode === 'joystick' || prefs.inputMode === 'keyboard'
    ? prefs.inputMode
    : 'keyboard';

const machine = new C64Machine();
const canvasHost = new CanvasHost(canvas);
const audioHost = new AudioHost();
let loop: FrameLoop | null = null;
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
  // Always NONE: chips DIGITAL_* remaps Space/cursors inside c64_key_down.
  // Host routes stick via c64_joystick masks (desktop joystick mode / touch / gamepad).
  machine.setJoystickType(JOY_TYPE.NONE);
}

function setInputMode(next: DesktopInputMode): void {
  if (inputMode === next) return;
  inputMode = next;
  clearKeyJoy(machine);
  applyJoystickChoice();
  syncInputModeBtn();
  savePrefs({ inputMode });
}

function setElVisible(el: HTMLElement, show: boolean): void {
  el.hidden = !show;
  el.classList.toggle('hidden', !show);
}

function joyPort(): 1 | 2 {
  return joystickSelect.value === '1' ? 1 : 2;
}

function refreshGameSelect(preferId?: string): void {
  const previous = preferId || gameSelect.value || prefs.lastGame || '';
  gameSelect.replaceChildren(
    ...library.map((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.label;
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

async function syncReadyState(): Promise<void> {
  const fwOk = await hasFirmware();
  const ready = fwOk && library.length > 0;

  setElVisible(firmwareFields, !fwOk);
  openRomsBtn.hidden = fwOk;
  setElVisible(setupGameField, fwOk && !ready);
  setElVisible(setupPanel, !ready);
  setElVisible(playControls, ready);

  if (!fwOk) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Upload your own dumps, or install Open ROMs (LGPL replacements — not Commodore originals).';
  } else if (!ready) {
    firmwareStatus.classList.remove('error');
    firmwareStatus.textContent =
      'Firmware ready. Add .prg / .t64 / .d64 / .tap software to continue.';
  } else {
    firmwareStatus.textContent = '';
  }

  startBtn.disabled = !ready;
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
  loop?.stop();
  touch?.setEnabled(false);
}

function resumeFromMenu(): void {
  if (!sessionStarted) return;
  overlay.classList.add('hidden');
  overlay.classList.remove('can-resume');
  hud.classList.remove('hidden');
  loop?.start();
  touch?.setEnabled(true);
}

function softReset(): void {
  machine.reset();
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
  menuBtn.classList.add('hidden');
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

/** Boot (or re-boot) firmware, wait for BASIC, then mount/load by file type. */
async function applyActiveSoftware(game: StoredGame): Promise<void> {
  const fw = await getFirmware();
  if (!fw) throw new Error('Firmware missing');
  // Never reboot underneath a live frame loop (double-init / concurrent exec).
  loop?.stop();
  const kind = mediaKindOf(game);
  const enableTape = kind === 'tap' || kind === 't64';
  machine.boot({
    kernal: fw.kernal,
    basic: fw.basic,
    chargen: fw.chargen,
    enableTape,
  });
  // c64_basic_run injects into the KERNAL keyboard buffer — only safe at READY.
  if (!(await machine.waitForBasicReady())) {
    console.warn('BASIC READY not detected; continuing with media load anyway');
  }
  machine.loadSoftware(game.fileName, game.data, kind);
  applyJoystickChoice();
}

async function start(): Promise<void> {
  const id = gameSelect.value;
  if (!id) {
    alert('Add firmware and at least one software file (.prg / .t64 / .d64 / .tap) first.');
    return;
  }
  startBtn.disabled = true;
  try {
    const game = await getGame(id);
    if (!game) throw new Error('Selected software missing');

    await machine.init();
    canvasHost.attach(machine);
    audioHost.attach(machine);
    bindJoyMachine(machine);
    await audioHost.start();

    await applyActiveSoftware(game);

    removeInput?.();
    removeInput = installInput(machine, {
      onReset: () => softReset(),
      onMute: () => audioHost.toggleMute(),
      onMenu: () => openMenu(),
      getJoystickPort: () => joyPort(),
      getInputMode: () => (touchDevice ? 'keyboard' : inputMode),
    });

    loop?.stop();
    loop = new FrameLoop(machine, canvasHost, audioHost);
    loop.start();

    savePrefs({ lastGame: id, joystick: joyPort() === 1 ? '1' : '2' });
    sessionStarted = true;
    document.documentElement.classList.add('session-started');
    overlay.classList.add('hidden');
    hud.classList.remove('hidden');
    touch?.setEnabled(true);
  } catch (err) {
    console.error(err);
    alert(err instanceof Error ? err.message : String(err));
  } finally {
    startBtn.disabled = library.length === 0 || !(await hasFirmware());
  }
}

/** When the library selection changes during a session, remount by extension. */
async function onGameSelectChange(): Promise<void> {
  const id = gameSelect.value;
  if (!id) return;
  savePrefs({ lastGame: id });
  if (!sessionStarted) return;
  try {
    const game = await getGame(id);
    if (!game) throw new Error('Selected software missing');
    await applyActiveSoftware(game);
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

openRomsBtn.addEventListener('click', async () => {
  openRomsBtn.disabled = true;
  firmwareStatus.classList.remove('error');
  firmwareStatus.textContent = 'Fetching MEGA65 Open ROMs…';
  try {
    await installOpenRoms();
    firmwareStatus.textContent =
      'Installed Open ROMs (kernal_generic / basic_generic / chargen_openroms). Not Commodore originals.';
    await refreshLibrary();
  } catch (err) {
    firmwareStatus.classList.add('error');
    firmwareStatus.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    openRomsBtn.disabled = false;
  }
});

setupGameFile.addEventListener('change', () => {
  void importGames(setupGameFile.files ?? []);
  setupGameFile.value = '';
});
addGameFile.addEventListener('change', () => {
  void importGames(addGameFile.files ?? []);
  addGameFile.value = '';
});

setupGameFile.accept = SOFTWARE_ACCEPT;
addGameFile.accept = SOFTWARE_ACCEPT;

startBtn.addEventListener('click', () => void start());
menuBtn.addEventListener('click', () => openMenu());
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

void (async () => {
  try {
    await machine.init();
  } catch (err) {
    console.warn('WASM preload failed (will retry on Start):', err);
  }
  await refreshLibrary(prefs.lastGame);
})();
