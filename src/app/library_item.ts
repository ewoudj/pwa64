/** Library-item home page: restart, snapshots, per-item settings, details, statistics. */

type LibraryItemRecord = {
  id: string;
  medium_name: string;
  settings: Record<string, string | boolean | number>;
  plays: number;
  play_time_ms: number;
  last_played: number;
};

type LibraryItemSettingKind = 'dropdown' | 'switch' | 'port';

type LibraryItemSettingDef = {
  key: string;
  kind: LibraryItemSettingKind;
  sourceMenu?: string;
  sourceButton?: string;
  sourceSwitch?: string;
  runningMenu: string;
  runningButton?: string;
  runningSwitch?: string;
  globalDefault: string | boolean | number;
};

const LIBRARY_ITEM_SETTINGS: LibraryItemSettingDef[] = [
  { key: 'max_speed', kind: 'switch', sourceSwitch: 'max_speed_switch', runningMenu: '', runningSwitch: 'running_max_speed_switch', globalDefault: false },
  { key: 'port1', kind: 'port', sourceMenu: 'choose_port1', sourceButton: 'button_port1', runningMenu: 'running_choose_port1', runningButton: 'running_button_port1', globalDefault: 'none' },
  { key: 'port2', kind: 'port', sourceMenu: 'choose_port2', sourceButton: 'button_port2', runningMenu: 'running_choose_port2', runningButton: 'running_button_port2', globalDefault: 'none' },
  { key: 'vic_rev', kind: 'dropdown', sourceMenu: 'choose_vic_rev', sourceButton: 'button_vic_rev', runningMenu: 'running_choose_vic_rev', runningButton: 'running_button_vic_rev', globalDefault: 'PAL 50Hz 6569 R3' },
  { key: 'sid_model', kind: 'dropdown', sourceMenu: 'choose_sid_model', sourceButton: 'button_sid_model', runningMenu: 'running_choose_sid_model', runningButton: 'running_button_sid_model', globalDefault: '8580' },
  { key: 'second_sid', kind: 'dropdown', sourceMenu: 'choose_2nd_sid_addr', sourceButton: 'button_2nd_sid', runningMenu: 'running_choose_2nd_sid_addr', runningButton: 'running_button_2nd_sid', globalDefault: 'disabled' },
  { key: 'touch_swap_move_button', kind: 'switch', sourceSwitch: 'touch_swap_move_button', runningMenu: '', runningSwitch: 'running_touch_swap_move_button', globalDefault: false },
  { key: 'vjoy_touch', kind: 'dropdown', sourceMenu: 'choose_vjoy_touch', sourceButton: 'button_vjoy_touch', runningMenu: 'running_choose_vjoy_touch', runningButton: 'running_button_vjoy_touch', globalDefault: 'base moves' },
  { key: 'vjoy_dead_zone', kind: 'dropdown', sourceMenu: 'choose_vjoy_dead_zone', sourceButton: 'button_vjoy_dead_zone', runningMenu: 'running_choose_vjoy_dead_zone', runningButton: 'running_button_vjoy_dead_zone', globalDefault: 14 },
  { key: 'movable_action_buttons', kind: 'switch', sourceSwitch: 'movable_action_buttons_in_settings_switch', runningMenu: '', runningSwitch: 'running_movable_action_buttons_switch', globalDefault: true },
  { key: 'floppy_drive_count', kind: 'dropdown', sourceMenu: 'choose_floppy_drive_count', sourceButton: 'button_floppy_drive_count', runningMenu: 'running_choose_floppy_drive_count', runningButton: 'running_button_floppy_drive_count', globalDefault: '1' },
  { key: 'OPT_DRV_POWER_SAVE', kind: 'switch', sourceSwitch: 'OPT_DRV_POWER_SAVE', runningMenu: '', runningSwitch: 'running_drv_power_save_switch', globalDefault: true },
  { key: 'frame_sync', kind: 'dropdown', sourceMenu: 'choose_speed', sourceButton: 'button_speed', runningMenu: 'running_choose_speed', runningButton: 'running_button_speed', globalDefault: '100%' },
  { key: 'run_ahead', kind: 'dropdown', sourceMenu: 'choose_run_ahead', sourceButton: 'button_run_ahead', runningMenu: 'running_choose_run_ahead', runningButton: 'running_button_run_ahead', globalDefault: '0 frame' },
  { key: 'expansion_ram', kind: 'dropdown', sourceMenu: 'choose_expansion_ram', sourceButton: 'button_expansion_ram', runningMenu: 'running_choose_expansion_ram', runningButton: 'running_button_expansion_ram', globalDefault: 'none' },
  { key: 'OPT_VIC_POWER_SAVE', kind: 'switch', sourceSwitch: 'OPT_VIC_POWER_SAVE', runningMenu: '', runningSwitch: 'running_vic_power_save_switch', globalDefault: true }
];

var library_item_bound = false;
var library_item_applying = false;
var library_item_suppress_play_count = false;
var library_item_active_id = '';
var library_item_play_started = 0;
var library_item_refresh_id = 0;
var library_item_note_chain: Promise<void> = Promise.resolve();
var library_item_global_snapshot: Record<string, string | null> | null = null;
var library_item_view_media_id: number | string | null = null;
var library_item_view_name = '';
var library_item_run_play_ms = 0;

type LibraryItemCarouselCard = {
  kind: 'current' | 'snapshot' | 'medium';
  id: string;
  created: number;
  screenshot: string;
  run_duration_ms: number | null;
  title: string;
};

function library_item_identity_key(raw: string): string
{
  if(typeof running_identity_key === 'function')
    return running_identity_key(raw);
  return String(raw || '').trim().toLocaleLowerCase('en-GB');
}

function library_item_id_for_running(): string
{
  const raw = typeof current_running_medium_name === 'function' ? current_running_medium_name() : '';
  return library_item_identity_key(raw);
}

function library_item_medium_name(): string
{
  return typeof current_running_medium_name === 'function' ? current_running_medium_name() : '';
}

function library_item_page_medium_name(): string
{
  if(library_item_view_name)
    return library_item_view_name;
  return library_item_medium_name();
}

function library_item_page_id(): string
{
  return library_item_identity_key(library_item_page_medium_name());
}

function library_item_page_is_running(): boolean
{
  const page_id = library_item_page_id();
  const running_id = library_item_id_for_running();
  return !!page_id && page_id === running_id;
}

function clear_library_item_view(): void
{
  library_item_view_media_id = null;
  library_item_view_name = '';
}

function open_library_item_page_for_media(item: { id?: unknown, name?: unknown } | null): void
{
  if(!item || item.id == null)
    return;
  library_item_view_media_id = item.id as number | string;
  library_item_view_name = String(item.name || '');
  try {
    if(typeof steamos_show_section === 'function')
      steamos_show_section('running');
    else if(typeof refresh_library_item_page === 'function')
      void refresh_library_item_page();
  } catch (e) {
    console.error(e);
  }
}

function empty_library_item(id: string, medium_name: string): LibraryItemRecord
{
  return {
    id: id,
    medium_name: medium_name,
    settings: {},
    plays: 0,
    play_time_ms: 0,
    last_played: 0
  };
}

async function load_or_create_library_item(id: string, medium_name: string): Promise<LibraryItemRecord>
{
  let record: LibraryItemRecord | null = null;
  try {
    record = await load_library_item(id) as LibraryItemRecord | null;
  } catch (e) {
    console.error('library item load failed', e);
  }
  if(!record)
    record = empty_library_item(id, medium_name);
  if(medium_name)
    record.medium_name = medium_name;
  if(!record.settings)
    record.settings = {};
  record.plays = Number(record.plays || 0);
  record.play_time_ms = Number(record.play_time_ms || 0);
  return record;
}

function snapshot_global_library_settings(): Record<string, string | null>
{
  const out: Record<string, string | null> = {};
  for(const def of LIBRARY_ITEM_SETTINGS)
  {
    if(def.key === 'max_speed')
      continue;
    try {
      out[def.key] = localStorage.getItem(def.key);
    } catch (_e) {
      out[def.key] = null;
    }
  }
  return out;
}

function restore_global_library_settings(snapshot: Record<string, string | null> | null): void
{
  if(!snapshot)
    return;
  for(const key of Object.keys(snapshot))
  {
    try {
      if(snapshot[key] == null)
        localStorage.removeItem(key);
      else
        localStorage.setItem(key, String(snapshot[key]));
    } catch (_e) {}
  }
}

function click_menu_value(menu_id: string, value: string): boolean
{
  const menu = document.getElementById(menu_id);
  if(!menu)
    return false;
  const want = String(value || '').trim().toLowerCase();
  const items = menu.querySelectorAll('a.dropdown-item');
  for(let i = 0; i < items.length; i++)
  {
    const item = items[i] as HTMLElement;
    const data = String(item.getAttribute('data-value') || '').trim().toLowerCase();
    const text = String(item.textContent || '').trim().toLowerCase();
    if(data === want || text === want)
    {
      item.click();
      return true;
    }
  }
  if((menu_id === 'choose_floppy_drive_count' || menu_id === 'running_choose_floppy_drive_count')
    && want !== 'one' && want !== 'two')
  {
    const two = want === '2' || want === 'two';
    return click_menu_value(menu_id, two ? 'two' : 'one');
  }
  return false;
}

function set_switch_checked(id: string, on: boolean): void
{
  const el = document.getElementById(id) as HTMLInputElement | null;
  if(!el)
    return;
  if(!!el.checked === !!on)
    return;
  el.checked = !!on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function read_live_library_setting(def: LibraryItemSettingDef): string | boolean | number
{
  if(def.kind === 'switch' && def.sourceSwitch)
  {
    const el = document.getElementById(def.sourceSwitch) as HTMLInputElement | null;
    return !!(el && el.checked);
  }
  if(def.key === 'port1')
  {
    try { return String(port1 || 'none'); } catch (_e) { return 'none'; }
  }
  if(def.key === 'port2')
  {
    try { return String(port2 || 'none'); } catch (_e) { return 'none'; }
  }
  if(def.sourceButton)
  {
    const btn = document.getElementById(def.sourceButton);
    if(btn)
    {
      const data = btn.getAttribute('data-value');
      if(data)
        return data;
      return String(btn.textContent || '').trim();
    }
  }
  try {
    return load_setting(def.key, def.globalDefault);
  } catch (_e) {
    return def.globalDefault;
  }
}

function apply_library_setting_value(def: LibraryItemSettingDef, value: string | boolean | number): void
{
  if(def.kind === 'switch' && def.sourceSwitch)
  {
    set_switch_checked(def.sourceSwitch, !!value);
    return;
  }
  if(def.kind === 'port' && def.sourceMenu)
  {
    click_menu_value(def.sourceMenu, String(value));
    return;
  }
  if(def.sourceMenu)
    click_menu_value(def.sourceMenu, String(value));
}

function library_setting_label_for_value(def: LibraryItemSettingDef, value: string | boolean | number): string
{
  const want = String(value == null ? '' : value).trim();
  const menus = [def.runningMenu, def.sourceMenu];
  for(const menu_id of menus)
  {
    if(!menu_id)
      continue;
    const menu = document.getElementById(menu_id);
    if(!menu)
      continue;
    const items = menu.querySelectorAll('a.dropdown-item');
    for(let i = 0; i < items.length; i++)
    {
      const item = items[i] as HTMLElement;
      const data = String(item.getAttribute('data-value') || '').trim();
      const text = String(item.textContent || '').trim();
      if(data.toLowerCase() === want.toLowerCase() || text.toLowerCase() === want.toLowerCase())
        return text || want;
    }
  }
  return want;
}

function sync_running_setting_controls(): void
{
  for(const def of LIBRARY_ITEM_SETTINGS)
  {
    const live = read_live_library_setting(def);
    if(def.kind === 'switch' && def.runningSwitch)
    {
      const el = document.getElementById(def.runningSwitch) as HTMLInputElement | null;
      if(el)
        el.checked = !!live;
      continue;
    }
    if(def.runningButton)
    {
      const src = def.sourceButton ? document.getElementById(def.sourceButton) : null;
      const dst = document.getElementById(def.runningButton);
      if(dst && src)
      {
        dst.textContent = src.textContent;
        const data = src.getAttribute('data-value');
        if(data)
          dst.setAttribute('data-value', data);
      }
    }
  }
}

function sync_library_item_page_setting_controls(record: LibraryItemRecord): void
{
  if(library_item_page_is_running())
  {
    sync_running_setting_controls();
    return;
  }
  for(const def of LIBRARY_ITEM_SETTINGS)
  {
    const stored = record.settings && Object.prototype.hasOwnProperty.call(record.settings, def.key)
      ? record.settings[def.key]
      : def.globalDefault;
    if(def.kind === 'switch' && def.runningSwitch)
    {
      const el = document.getElementById(def.runningSwitch) as HTMLInputElement | null;
      if(el)
        el.checked = !!stored;
      continue;
    }
    if(def.runningButton)
    {
      const dst = document.getElementById(def.runningButton);
      if(dst)
      {
        dst.textContent = library_setting_label_for_value(def, stored);
        dst.setAttribute('data-value', String(stored));
      }
    }
  }
}

async function persist_library_item_setting_value(key: string, value: string | boolean | number): Promise<void>
{
  const id = library_item_page_id();
  if(!id)
    return;
  const record = await load_or_create_library_item(id, library_item_page_medium_name());
  record.settings[key] = value;
  try {
    await save_library_item(record);
  } catch (e) {
    console.error('library item settings save failed', e);
  }
}

async function persist_library_item_settings_from_live(): Promise<void>
{
  const id = library_item_page_id();
  if(!id)
    return;
  const record = await load_or_create_library_item(id, library_item_page_medium_name());
  for(const def of LIBRARY_ITEM_SETTINGS)
    record.settings[def.key] = read_live_library_setting(def);
  try {
    await save_library_item(record);
  } catch (e) {
    console.error('library item settings save failed', e);
  }
}

async function apply_library_item_settings(id: string): Promise<void>
{
  if(!id)
    return;
  const record = await load_or_create_library_item(id, library_item_medium_name());
  library_item_applying = true;
  const globals = snapshot_global_library_settings();
  library_item_global_snapshot = globals;
  try {
    for(const def of LIBRARY_ITEM_SETTINGS)
    {
      if(record.settings && Object.prototype.hasOwnProperty.call(record.settings, def.key))
        apply_library_setting_value(def, record.settings[def.key]);
    }
  } finally {
    restore_global_library_settings(globals);
    library_item_applying = false;
    sync_running_setting_controls();
  }
}

function library_item_machine_running(): boolean
{
  try {
    if(typeof running !== 'undefined')
      return !!running;
  } catch (_e) {}
  return false;
}

function library_item_settings_open(): boolean
{
  try {
    return document.body.classList.contains('menu-panel-open');
  } catch (_e) {
    return false;
  }
}

function library_item_current_run_duration_ms(): number
{
  let ms = Number(library_item_run_play_ms || 0);
  if(library_item_play_started)
    ms += Date.now() - library_item_play_started;
  return Math.max(0, Math.round(ms));
}

function reset_library_item_run_duration(): void
{
  library_item_run_play_ms = 0;
}

async function flush_library_item_play_time(): Promise<void>
{
  if(!library_item_active_id || !library_item_play_started)
    return;
  const elapsed = Date.now() - library_item_play_started;
  library_item_play_started = 0;
  library_item_run_play_ms = Number(library_item_run_play_ms || 0) + Math.max(0, elapsed);
  if(elapsed < 250)
    return;
  const record = await load_or_create_library_item(library_item_active_id, library_item_medium_name());
  record.play_time_ms = Number(record.play_time_ms || 0) + elapsed;
  try {
    await save_library_item(record);
  } catch (e) {
    console.error('library item play time save failed', e);
  }
}

function start_library_item_play_clock(): void
{
  if(!library_item_active_id)
    return;
  if(library_item_settings_open() || !library_item_machine_running())
    return;
  if(!library_item_play_started)
    library_item_play_started = Date.now();
}

function note_library_item_run(increment_play: boolean): Promise<void>
{
  const run = library_item_note_chain.then(function () {
    return note_library_item_run_now(increment_play);
  });
  library_item_note_chain = run.then(function () {}, function () {});
  return run;
}

async function note_library_item_run_now(increment_play: boolean): Promise<void>
{
  const should_increment = increment_play && !library_item_suppress_play_count;
  const id = library_item_id_for_running();
  if(!id)
  {
    await flush_library_item_play_time();
    library_item_active_id = '';
    return;
  }
  if(library_item_active_id && library_item_active_id !== id)
    await flush_library_item_play_time();
  const record = await load_or_create_library_item(id, library_item_medium_name());
  if(should_increment)
  {
    reset_library_item_run_duration();
    record.plays = Number(record.plays || 0) + 1;
    record.last_played = Date.now();
    try {
      await save_library_item(record);
    } catch (e) {
      console.error('library item play count save failed', e);
    }
  }
  library_item_active_id = id;
  await apply_library_item_settings(id);
  start_library_item_play_clock();
}

function format_library_play_time(ms: number): string
{
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if(hours > 0)
    return hours + ' h ' + minutes + ' min';
  if(minutes > 0)
    return minutes + ' min ' + seconds + ' s';
  return seconds + ' s';
}

function format_library_bytes(size: number): string
{
  const n = Number(size || 0);
  if(n < 1024)
    return n + ' bytes';
  if(n < 1024 * 1024)
    return (n / 1024).toFixed(n < 10 * 1024 ? 1 : 0) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

function format_library_when(created: number): string
{
  if(!created)
    return '';
  if(typeof format_running_snapshot_time === 'function')
    return format_running_snapshot_time(created);
  return '';
}

function set_row_value(id: string, text: string): void
{
  const el = document.getElementById(id);
  if(el)
    el.textContent = text || '—';
}

async function find_running_media_file(): Promise<any>
{
  if(library_item_view_media_id != null && typeof get_media_file_per_id === 'function')
  {
    try {
      const viewed = await get_media_file_per_id(library_item_view_media_id);
      if(viewed)
        return viewed;
    } catch (_e) {}
  }
  const name = library_item_page_medium_name();
  if(!name)
    return null;
  try {
    if(typeof find_media_file_by_name === 'function')
    {
      const exact = await find_media_file_by_name(name);
      if(exact)
        return exact;
    }
  } catch (_e) {}
  try {
    const rows = await list_media_files();
    const want = typeof running_identity_key === 'function' ? running_identity_key(name) : name.toLowerCase();
    for(const row of rows)
    {
      const row_name = row && row.name ? String(row.name) : '';
      const key = typeof running_identity_key === 'function' ? running_identity_key(row_name) : row_name.toLowerCase();
      if(key && key === want)
        return row;
    }
  } catch (e) {
    console.error('library item media lookup failed', e);
  }
  return null;
}

function snapshot_matches_library_item(snap: any, id: string): boolean
{
  if(!snap || !id)
    return false;
  const keys: string[] = [];
  const add = (raw: unknown) => {
    const key = typeof running_identity_key === 'function'
      ? running_identity_key(String(raw || ''))
      : String(raw || '').trim().toLowerCase();
    if(key && keys.indexOf(key) < 0)
      keys.push(key);
  };
  add(snap.title);
  const media = snap.media_names;
  if(media && typeof media === 'object')
  {
    if(Array.isArray(media))
    {
      for(const item of media)
        add(item);
    }
    else
    {
      for(const name of Object.keys(media))
        add((media as Record<string, unknown>)[name]);
    }
  }
  return keys.indexOf(id) >= 0;
}

async function list_snapshots_for_library_item(id: string): Promise<any[]>
{
  let rows: any[] = [];
  try {
    rows = await list_all_snapshots() as any[];
  } catch (e) {
    console.error('library item snapshot list failed', e);
    return [];
  }
  const matched = rows.filter(function (snap) { return snapshot_matches_library_item(snap, id); });
  matched.sort(function (a, b) {
    return Number(b.created || 0) - Number(a.created || 0);
  });
  return matched;
}

async function take_library_item_snapshot(): Promise<void>
{
  if(!library_item_page_is_running())
    return;
  const title = (typeof display_running_medium_name === 'function'
      ? display_running_medium_name(library_item_page_medium_name())
      : '')
    || library_item_page_medium_name()
    || (typeof global_apptitle !== 'undefined' ? String(global_apptitle) : 'Snapshot');
  try {
    if(typeof wasm_halt === 'function')
      wasm_halt();
  } catch (_e) {}
  try {
    const snapshot_json = wasm_take_user_snapshot();
    const snap_obj = JSON.parse(snapshot_json);
    const snapshot_buffer = new Uint8Array(Module.HEAPU8.buffer, snap_obj.address, snap_obj.size);
    await save_snapshot(title, snapshot_buffer.slice(0, snap_obj.size));
  } catch (e) {
    console.error('library item snapshot save failed', e);
  }
  try {
    if(typeof running !== 'undefined' && running)
      wasm_run();
  } catch (_e) {}
  await refresh_library_item_page();
}

async function wait_for_library_item_run_note(): Promise<void>
{
  const started = Date.now();
  while(!library_item_active_id && Date.now() - started < 10000)
    await new Promise(function (resolve) { setTimeout(resolve, 40); });
  await library_item_note_chain;
}

async function count_library_item_restart_play(): Promise<void>
{
  const id = library_item_id_for_running();
  if(!id)
    return;
  const record = await load_or_create_library_item(id, library_item_medium_name());
  reset_library_item_run_duration();
  record.plays = Number(record.plays || 0) + 1;
  record.last_played = Date.now();
  try {
    await save_library_item(record);
  } catch (e) {
    console.error('library item play count save failed', e);
  }
}

async function restart_library_item(): Promise<void>
{
  await flush_library_item_play_time();
  const media = await find_running_media_file();
  if(media && media.id != null && typeof load_media_file_by_id === 'function')
  {
    library_item_suppress_play_count = true;
    library_item_active_id = '';
    try {
      await load_media_file_by_id(media.id);
      await wait_for_library_item_run_note();
      await note_library_item_run(false);
      await count_library_item_restart_play();
    } finally {
      library_item_suppress_play_count = false;
    }
    return;
  }
  try {
    if(typeof file_slot_file_name !== 'undefined' && file_slot_file_name
      && typeof file_slot_file !== 'undefined' && file_slot_file
      && typeof run_file_without_options_dialog === 'function')
    {
      library_item_suppress_play_count = true;
      library_item_active_id = '';
      try {
        run_file_without_options_dialog();
        try { $('#navbar').collapse('hide'); } catch (_e) {}
        await wait_for_library_item_run_note();
        await note_library_item_run(false);
        await count_library_item_restart_play();
      } finally {
        library_item_suppress_play_count = false;
      }
    }
  } catch (e) {
    console.error('library item restart failed', e);
  }
}

function library_item_file_menu_html(name: string): string
{
  const middle = typeof media_middle_menu_items === 'function' ? media_middle_menu_items(name) : [];
  let html = '<a class="dropdown-item" href="#" data-media-action="run">Run</a>';
  for(let i = 0; i < middle.length; i++)
  {
    const label = String(middle[i].label || '');
    const action = String(middle[i].action || '');
    html += '<a class="dropdown-item" href="#" data-media-action="' + action + '">'
      + label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      + '</a>';
  }
  html += '<a class="dropdown-item" href="#" data-media-action="download">Download</a>'
    + '<a class="dropdown-item" href="#" data-media-action="delete">Delete</a>';
  return html;
}

async function handle_library_item_file_action(action: string, media_id: number | string): Promise<void>
{
  if(action === 'run' && typeof load_media_file_by_id === 'function')
  {
    await load_media_file_by_id(media_id);
    return;
  }
  if(action === 'insert-disk-8' && typeof insert_media_file_by_id === 'function')
  {
    await insert_media_file_by_id(media_id, 8);
    return;
  }
  if(action === 'insert-disk-9' && typeof insert_media_file_by_id === 'function')
  {
    await insert_media_file_by_id(media_id, 9);
    return;
  }
  if((action === 'insert-tape' || action === 'insert-cart') && typeof insert_media_file_by_id === 'function')
  {
    await insert_media_file_by_id(media_id, 0);
    return;
  }
  if(action === 'download' && typeof download_media_file_by_id === 'function')
  {
    await download_media_file_by_id(media_id);
    return;
  }
  if(action === 'delete' && typeof delete_media_row_by_id === 'function')
  {
    await delete_media_row_by_id(media_id);
    clear_library_item_view();
    try {
      if(typeof steamos_show_section === 'function')
        steamos_show_section('media');
    } catch (e) {
      console.error(e);
    }
  }
}

function render_library_item_file_menu(media: { id?: unknown, name?: unknown } | null): void
{
  const wrap = document.getElementById('running_file_menu_wrap');
  const menu = document.getElementById('running_file_menu');
  if(!wrap || !menu)
    return;
  if(!media || media.id == null)
  {
    wrap.setAttribute('hidden', '');
    menu.innerHTML = '';
    wrap.removeAttribute('data-media-id');
    return;
  }
  wrap.removeAttribute('hidden');
  wrap.setAttribute('data-media-id', String(media.id));
  menu.innerHTML = library_item_file_menu_html(String(media.name || ''));
}

async function refresh_library_item_page(): Promise<void>
{
  const refresh_id = ++library_item_refresh_id;
  const id = library_item_page_id();
  const medium = library_item_page_medium_name();
  const record = id ? await load_or_create_library_item(id, medium) : empty_library_item('', '');
  if(refresh_id !== library_item_refresh_id)
    return;

  const media = await find_running_media_file();
  if(refresh_id !== library_item_refresh_id)
    return;

  let file_name = media && media.name ? String(media.name) : '';
  if(!file_name && library_item_page_is_running())
  {
    try {
      if(typeof file_slot_file_name !== 'undefined' && file_slot_file_name)
        file_name = String(file_slot_file_name);
    } catch (_e) {}
  }
  if(!file_name)
    file_name = medium || '';
  set_row_value('running_detail_name', file_name);
  const ext = file_name.indexOf('.') >= 0 ? file_name.slice(file_name.lastIndexOf('.') + 1).toUpperCase() : '';
  set_row_value('running_detail_type', ext);
  let size = media && (media.size != null ? media.size : (media.data && media.data.byteLength)) || 0;
  if(!size && library_item_page_is_running())
  {
    try {
      if(typeof file_slot_file !== 'undefined' && file_slot_file)
        size = file_slot_file.size || file_slot_file.byteLength || file_slot_file.length || 0;
    } catch (_e) {}
  }
  set_row_value('running_detail_size', size ? format_library_bytes(Number(size)) : '');
  set_row_value('running_detail_uploaded', media && media.uploaded ? format_library_when(Number(media.uploaded)) : '');
  set_row_value('running_detail_last_run', media && media.lastRun ? format_library_when(Number(media.lastRun)) : '');

  let mounted = '';
  if(library_item_page_is_running())
  {
    try {
      if(typeof collect_device_media_names === 'function')
      {
        const names = collect_device_media_names();
        const parts: string[] = [];
        if(names)
        {
          for(const key of Object.keys(names))
          {
            const value = String((names as Record<string, unknown>)[key] || '').trim();
            if(value)
              parts.push(value);
          }
        }
        mounted = parts.join(', ');
      }
    } catch (_e) {}
  }
  set_row_value('running_detail_mounted', mounted || file_name);
  render_library_item_file_menu(media);

  let play_ms = Number(record.play_time_ms || 0);
  if(library_item_play_started && library_item_active_id === id)
    play_ms += Date.now() - library_item_play_started;
  set_row_value('running_stat_plays', String(record.plays || 0));
  set_row_value('running_stat_play_time', format_library_play_time(play_ms));

  const resume_btn = document.getElementById('running_resume_button') as HTMLButtonElement | null;
  if(resume_btn)
    resume_btn.disabled = !id;

  const restart_btn = document.getElementById('running_restart_button') as HTMLButtonElement | null;
  if(restart_btn)
    restart_btn.disabled = !id;

  const take_btn = document.getElementById('running_take_snapshot_button') as HTMLButtonElement | null;
  if(take_btn)
    take_btn.disabled = !library_item_page_is_running();

  const delete_btn = document.getElementById('running_delete_button') as HTMLButtonElement | null;
  if(delete_btn)
    delete_btn.disabled = !(media && media.id != null);

  sync_library_item_page_setting_controls(record);
  const snaps = id ? await list_snapshots_for_library_item(id) : [];
  if(refresh_id !== library_item_refresh_id)
    return;
  await refresh_library_item_carousel(id, snaps, refresh_id);
}

function bind_library_item_page(): void
{
  if(library_item_bound)
    return;
  library_item_bound = true;

  bind_library_item_carousel();

  const resume = document.getElementById('running_resume_button');
  if(resume)
    resume.addEventListener('click', function () { void resume_library_item_selection(); });

  const restart = document.getElementById('running_restart_button');
  if(restart)
    restart.addEventListener('click', function () { void restart_library_item(); });

  const take = document.getElementById('running_take_snapshot_button');
  if(take)
    take.addEventListener('click', function () { void take_library_item_snapshot(); });

  const del = document.getElementById('running_delete_button');
  if(del)
    del.addEventListener('click', function () { void delete_library_item(); });

  const actions = document.getElementById('running_action_buttons');
  if(actions)
  {
    actions.addEventListener('click', function () {
      const original = document.getElementById('button_custom_key');
      if(original)
        original.click();
    });
  }

  for(const def of LIBRARY_ITEM_SETTINGS)
  {
    if(def.kind === 'switch' && def.runningSwitch && def.sourceSwitch)
    {
      const sw = document.getElementById(def.runningSwitch) as HTMLInputElement | null;
      if(!sw)
        continue;
      sw.addEventListener('change', function () {
        if(library_item_applying)
          return;
        if(!library_item_page_is_running())
        {
          void persist_library_item_setting_value(def.key, !!sw.checked);
          return;
        }
        const globals = snapshot_global_library_settings();
        set_switch_checked(def.sourceSwitch as string, !!sw.checked);
        void persist_library_item_settings_from_live().then(function () {
          restore_global_library_settings(globals);
          sync_running_setting_controls();
        });
      });
      continue;
    }
    if(!def.runningMenu)
      continue;
    const menu = document.getElementById(def.runningMenu);
    if(!menu)
      continue;
    menu.addEventListener('click', function (event: Event) {
      const target = event.target as HTMLElement | null;
      const item = target && target.closest ? target.closest('a.dropdown-item') as HTMLElement | null : null;
      if(!item || !menu.contains(item))
        return;
      event.preventDefault();
      if(library_item_applying)
        return;
      const value = item.getAttribute('data-value') || String(item.textContent || '').trim();
      if(!library_item_page_is_running())
      {
        if(def.runningButton)
        {
          const dst = document.getElementById(def.runningButton);
          if(dst)
          {
            dst.textContent = String(item.textContent || value).trim();
            dst.setAttribute('data-value', value);
          }
        }
        void persist_library_item_setting_value(def.key, value);
        return;
      }
      const globals = snapshot_global_library_settings();
      if(def.sourceMenu)
        click_menu_value(def.sourceMenu, value);
      void persist_library_item_settings_from_live().then(function () {
        restore_global_library_settings(globals);
        sync_running_setting_controls();
      });
    });
  }

  const file_menu = document.getElementById('running_file_menu');
  if(file_menu)
  {
    file_menu.addEventListener('click', function (event: Event) {
      const target = event.target as HTMLElement | null;
      const item = target && target.closest ? target.closest('a.dropdown-item') as HTMLElement | null : null;
      if(!item || !file_menu.contains(item))
        return;
      event.preventDefault();
      const action = item.getAttribute('data-media-action') || '';
      const wrap = document.getElementById('running_file_menu_wrap');
      const media_id = wrap ? wrap.getAttribute('data-media-id') : '';
      try { hide_open_sd_dropdowns(); } catch (_e) {}
      if(!action || !media_id)
        return;
      void handle_library_item_file_action(action, media_id);
    });
  }

  const pause_clock = () => { void flush_library_item_play_time(); };
  window.addEventListener('pagehide', pause_clock);
  document.addEventListener('visibilitychange', function () {
    if(document.visibilityState === 'hidden')
      pause_clock();
    else
      start_library_item_play_clock();
  });
  try {
    $('#navbar').on('show.bs.collapse.libraryItem', function () {
      void flush_library_item_play_time();
    });
    $('#navbar').on('hidden.bs.collapse.libraryItem', function () {
      start_library_item_play_clock();
    });
  } catch (_e) {}
}

const LIBRARY_ITEM_CAROUSEL_CLICK_SLOP = 8;
const LIBRARY_ITEM_CAROUSEL_SETTLE_MS = 80;
const LIBRARY_ITEM_PLAY_SVG = '<svg viewBox="0 0 24 24" focusable="false"><path d="M8.34 5.8v12.4L19.2 12Z"/></svg>';

var library_item_carousel_bound = false;
var library_item_carousel_index = 0;
var library_item_carousel_refresh_id = 0;
var library_item_carousel_drag: { pointerId: number, startX: number, startScroll: number, startIndex: number } | null = null;
var library_item_carousel_touch: { startX: number, startScroll: number, startIndex: number } | null = null;
var library_item_carousel_settle_timer = 0;
var library_item_carousel_click_blocked = false;
var library_item_carousel_gesture_x = 0;
var library_item_carousel_gesture_scroll = 0;

function library_item_carousel_el(): HTMLElement | null
{
  return document.getElementById('running_item_carousel');
}

function library_item_carousel_cards(): HTMLElement[]
{
  const carousel = library_item_carousel_el();
  if(!carousel)
    return [];
  return Array.prototype.slice.call(carousel.querySelectorAll('.sd-resume-card'));
}

function library_item_stored_duration(raw: unknown): number | null
{
  if(raw == null || raw === '')
    return null;
  const n = Number(raw);
  if(!Number.isFinite(n) || n < 0)
    return null;
  return Math.round(n);
}

function format_library_item_carousel_caption(created: number, duration_ms: number | null): string
{
  const when = format_library_when(created);
  if(duration_ms == null)
    return when;
  const spent = format_library_play_time(duration_ms);
  if(when && spent)
    return when + ' · ' + spent;
  return when || spent;
}

function library_item_snapshot_screenshot(snap: any): string
{
  try {
    const data = snap && snap.data;
    if(!data || typeof screenshot_png_from_snapshot !== 'function')
      return '';
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    let shot = screenshot_png_from_snapshot(bytes);
    if(shot && typeof screenshot_is_blank === 'function' && screenshot_is_blank(shot))
      return '';
    return shot || '';
  } catch (_e) {
    return '';
  }
}

function library_item_medium_run_matches(row: any, id: string): boolean
{
  if(!row || !id)
    return false;
  try {
    if(typeof record_matches_running_game === 'function')
      return record_matches_running_game(row, id);
  } catch (_e) {}
  const name = row.medium_name || row.app_title || '';
  return library_item_identity_key(String(name)) === id;
}

async function collect_library_item_carousel_cards(id: string, snaps: any[]): Promise<LibraryItemCarouselCard[]>
{
  const cards: LibraryItemCarouselCard[] = [];
  let current: {
    id?: number | string | null;
    created?: number;
    screenshot?: string;
    run_duration_ms?: number;
    medium_name?: string;
    app_title?: string;
    kind?: string;
  } | null = null;
  try {
    if(typeof find_last_saved_instance_for_running_game === 'function')
      current = await find_last_saved_instance_for_running_game();
  } catch (e) {
    console.error(e);
  }
  if(current)
  {
    cards.push({
      kind: 'current',
      id: current.id != null ? String(current.id) : 'current',
      created: Number(current.created || 0),
      screenshot: current.screenshot || '',
      run_duration_ms: library_item_stored_duration(current.run_duration_ms),
      title: current.medium_name || current.app_title || ''
    });
  }

  const previous: LibraryItemCarouselCard[] = [];
  try {
    if(typeof list_medium_runs === 'function')
    {
      const rows = await list_medium_runs();
      for(const row of rows)
      {
        if(!library_item_medium_run_matches(row, id))
          continue;
        if(current && current.kind === 'medium' && current.id != null && String(row.id) === String(current.id))
          continue;
        const shot = (typeof instance_screenshot === 'function' ? instance_screenshot(row) : '')
          || (row && row.screenshot ? String(row.screenshot) : '');
        previous.push({
          kind: 'medium',
          id: row && row.id != null ? String(row.id) : '',
          created: Number(row && row.created || 0),
          screenshot: shot,
          run_duration_ms: library_item_stored_duration(row && row.run_duration_ms),
          title: String(row && (row.medium_name || row.app_title) || '')
        });
      }
    }
  } catch (e) {
    console.error('library item medium run carousel lookup failed', e);
  }
  for(const snap of snaps)
  {
    previous.push({
      kind: 'snapshot',
      id: snap && snap.id != null ? String(snap.id) : '',
      created: Number(snap && snap.created || 0),
      screenshot: library_item_snapshot_screenshot(snap),
      run_duration_ms: library_item_stored_duration(snap && snap.run_duration_ms),
      title: String(snap && snap.title || '')
    });
  }
  previous.sort(function (a, b) {
    return Number(b.created || 0) - Number(a.created || 0);
  });
  for(const card of previous)
    cards.push(card);
  return cards;
}

function layout_library_item_carousel(): void
{
  const carousel = library_item_carousel_el();
  if(!carousel)
    return;
  const availW = carousel.clientWidth || carousel.getBoundingClientRect().width;
  if(!availW)
    return;
  const img = carousel.querySelector('.sd-resume-card-current img, .sd-resume-card img') as HTMLImageElement | null;
  const aspect = img && img.naturalWidth && img.naturalHeight
    ? img.naturalWidth / img.naturalHeight
    : 384 / 272;
  const content = document.querySelector('.sd-content') as HTMLElement | null;
  const homeH = content && content.clientHeight ? content.clientHeight : (window.innerHeight || 0);
  const maxShotH = homeH * 0.3;
  let cardW = availW * 0.8;
  const maxWFromH = maxShotH * aspect;
  if(maxWFromH > 0 && cardW > maxWFromH)
    cardW = maxWFromH;
  if(cardW < 1)
    return;
  const cardWpx = Math.round(cardW) + 'px';
  carousel.style.setProperty('--sd-resume-card-w', cardWpx);
  const shelf = carousel.parentElement;
  if(shelf)
    shelf.style.setProperty('--sd-resume-card-w', cardWpx);
}

function library_item_carousel_target_scroll(index: number): number
{
  const carousel = library_item_carousel_el();
  const cards = library_item_carousel_cards();
  if(!carousel || !cards.length)
    return 0;
  if(index <= 0)
    return 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  const card = cards[index];
  const carouselRect = carousel.getBoundingClientRect();
  const cardRect = card.getBoundingClientRect();
  let left = carousel.scrollLeft + (cardRect.left - carouselRect.left) - (carousel.clientWidth - cardRect.width) / 2;
  if(left < 0)
    left = 0;
  const max = Math.max(0, carousel.scrollWidth - carousel.clientWidth);
  if(left > max)
    left = max;
  return left;
}

function library_item_carousel_nearest_index(): number
{
  const carousel = library_item_carousel_el();
  const cards = library_item_carousel_cards();
  if(!carousel || !cards.length)
    return 0;
  let best = 0;
  let bestDist = Infinity;
  for(let i = 0; i < cards.length; i++)
  {
    const dist = Math.abs(library_item_carousel_target_scroll(i) - carousel.scrollLeft);
    if(dist < bestDist)
    {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function library_item_carousel_update_nav(): void
{
  const prev = document.getElementById('running_item_prev') as HTMLButtonElement | null;
  const next = document.getElementById('running_item_next') as HTMLButtonElement | null;
  const cards = library_item_carousel_cards();
  const last = Math.max(0, cards.length - 1);
  if(prev)
    prev.disabled = library_item_carousel_index <= 0 || !cards.length;
  if(next)
    next.disabled = library_item_carousel_index >= last || !cards.length;
}

function library_item_carousel_set_active(index: number): void
{
  const cards = library_item_carousel_cards();
  if(!cards.length)
    return;
  if(index < 0)
    index = 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  library_item_carousel_index = index;
  for(let i = 0; i < cards.length; i++)
  {
    const on = i === index;
    cards[i].classList.toggle('is-active', on);
    if(on)
      cards[i].setAttribute('aria-current', 'true');
    else
      cards[i].removeAttribute('aria-current');
  }
  library_item_carousel_update_nav();
}

function library_item_carousel_goto(index: number, smooth?: boolean): void
{
  const carousel = library_item_carousel_el();
  const cards = library_item_carousel_cards();
  if(!carousel || !cards.length)
    return;
  if(index < 0)
    index = 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  library_item_carousel_set_active(index);
  carousel.scrollTo({
    left: library_item_carousel_target_scroll(index),
    behavior: smooth === false ? 'auto' : 'smooth'
  });
}

function library_item_carousel_settle(): void
{
  const carousel = library_item_carousel_el();
  if(!carousel || library_item_carousel_drag || library_item_carousel_touch)
    return;
  library_item_carousel_goto(library_item_carousel_nearest_index());
}

function library_item_carousel_schedule_settle(): void
{
  if(library_item_carousel_settle_timer)
    clearTimeout(library_item_carousel_settle_timer);
  library_item_carousel_settle_timer = window.setTimeout(function () {
    library_item_carousel_settle_timer = 0;
    library_item_carousel_settle();
  }, LIBRARY_ITEM_CAROUSEL_SETTLE_MS);
}

function render_library_item_carousel(cards: LibraryItemCarouselCard[]): void
{
  const carousel = library_item_carousel_el();
  const group = document.getElementById('running_screenshot_group');
  if(!carousel || !group)
    return;
  carousel.innerHTML = '';
  if(!cards.length)
  {
    group.setAttribute('hidden', '');
    return;
  }
  group.removeAttribute('hidden');
  for(let i = 0; i < cards.length; i++)
  {
    const item = cards[i];
    const is_current = item.kind === 'current';
    const card = document.createElement('div');
    card.className = 'sd-resume-card' + (is_current ? ' sd-resume-card-current' : ' sd-resume-card-prev');
    card.setAttribute('role', is_current ? 'button' : 'listitem');
    card.tabIndex = 0;
    card.setAttribute('data-carousel-kind', item.kind);
    card.setAttribute('data-carousel-id', item.id);
    card.setAttribute('data-carousel-title', item.title);
    const caption = format_library_item_carousel_caption(item.created, item.run_duration_ms);
    card.setAttribute('aria-label', is_current ? 'Resume' : (caption || 'Load snapshot'));
    const shot = document.createElement('div');
    shot.className = 'sd-resume-paused';
    if(is_current)
    {
      shot.id = 'running_screenshot_hit';
      shot.setAttribute('role', 'button');
      shot.tabIndex = 0;
      shot.setAttribute('aria-label', 'Resume');
    }
    const img = document.createElement('img');
    img.className = is_current ? 'sd-resume-screenshot' : 'sd-resume-card-shot';
    img.alt = is_current ? 'Screenshot of the last saved instance' : '';
    img.draggable = false;
    img.addEventListener('load', function () {
      layout_library_item_carousel();
      library_item_carousel_goto(library_item_carousel_index, false);
    });
    if(item.screenshot)
      img.src = item.screenshot;
    if(is_current)
      img.id = 'running_screenshot';
    const play = document.createElement('span');
    play.className = 'sd-resume-play';
    play.setAttribute('aria-hidden', 'true');
    play.innerHTML = LIBRARY_ITEM_PLAY_SVG;
    shot.appendChild(img);
    shot.appendChild(play);
    const cap = document.createElement('div');
    cap.className = 'sd-resume-card-caption';
    cap.textContent = caption;
    card.appendChild(shot);
    card.appendChild(cap);
    carousel.appendChild(card);
  }
  layout_library_item_carousel();
  library_item_carousel_index = 0;
  library_item_carousel_goto(0, false);
}

async function refresh_library_item_carousel(id: string, snaps: any[], page_refresh_id: number): Promise<void>
{
  const refresh_id = ++library_item_carousel_refresh_id;
  const cards = id ? await collect_library_item_carousel_cards(id, snaps) : [];
  if(refresh_id !== library_item_carousel_refresh_id || page_refresh_id !== library_item_refresh_id)
    return;
  render_library_item_carousel(cards);
}

async function resume_library_item_selection(): Promise<void>
{
  const cards = library_item_carousel_cards();
  const card = cards[library_item_carousel_index] || cards[0] || null;
  if(card)
  {
    await load_library_item_carousel_card(card);
    return;
  }
  if(typeof restore_running_saved_instance === 'function')
    await restore_running_saved_instance();
  else if(typeof resume_from_paused_screenshot === 'function')
    resume_from_paused_screenshot();
}

async function delete_library_item(): Promise<void>
{
  const media = await find_running_media_file();
  if(!media || media.id == null)
    return;
  await handle_library_item_file_action('delete', media.id as number | string);
}

async function load_library_item_carousel_card(card: HTMLElement): Promise<void>
{
  const kind = card.getAttribute('data-carousel-kind') || '';
  const id = card.getAttribute('data-carousel-id') || '';
  if(kind === 'current')
  {
    if(typeof restore_running_saved_instance === 'function')
      await restore_running_saved_instance();
    return;
  }
  if(kind === 'medium' && id && typeof restore_medium_run_from_carousel === 'function')
  {
    await restore_medium_run_from_carousel(id);
    return;
  }
  if(kind === 'snapshot' && id)
  {
    try {
      const collector = typeof get_data_collector === 'function' ? get_data_collector('snapshots') : null;
      const title = card.getAttribute('data-carousel-title') || '';
      if(collector && typeof collector.show_detail === 'function')
        collector.show_detail(title, Number(id) || id);
    } catch (e) {
      console.error('library item snapshot load failed', e);
    }
  }
}

function bind_library_item_carousel(): void
{
  if(library_item_carousel_bound)
    return;
  const carousel = library_item_carousel_el();
  if(!carousel)
    return;
  library_item_carousel_bound = true;

  window.addEventListener('resize', function () {
    layout_library_item_carousel();
    library_item_carousel_goto(library_item_carousel_index, false);
  });
  carousel.addEventListener('pointerdown', function (event: PointerEvent) {
    if(event.pointerType === 'touch' || event.button !== 0)
      return;
    library_item_carousel_gesture_x = event.clientX;
    library_item_carousel_gesture_scroll = carousel.scrollLeft;
    library_item_carousel_click_blocked = false;
    library_item_carousel_drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: carousel.scrollLeft,
      startIndex: library_item_carousel_index
    };
    carousel.classList.add('is-dragging');
  });
  window.addEventListener('pointermove', function (event: PointerEvent) {
    if(!library_item_carousel_drag || library_item_carousel_drag.pointerId !== event.pointerId)
      return;
    const dx = event.clientX - library_item_carousel_drag.startX;
    if(Math.abs(dx) > LIBRARY_ITEM_CAROUSEL_CLICK_SLOP)
      library_item_carousel_click_blocked = true;
    carousel.scrollLeft = library_item_carousel_drag.startScroll - dx;
  });
  const end_drag = function (event: PointerEvent) {
    if(!library_item_carousel_drag || library_item_carousel_drag.pointerId !== event.pointerId)
      return;
    if(Math.abs(event.clientX - library_item_carousel_gesture_x) > LIBRARY_ITEM_CAROUSEL_CLICK_SLOP)
      library_item_carousel_click_blocked = true;
    library_item_carousel_drag = null;
    carousel.classList.remove('is-dragging');
    library_item_carousel_schedule_settle();
  };
  window.addEventListener('pointerup', end_drag);
  window.addEventListener('pointercancel', end_drag);
  carousel.addEventListener('touchstart', function (event: TouchEvent) {
    if(!event.touches.length)
      return;
    library_item_carousel_gesture_x = event.touches[0].clientX;
    library_item_carousel_gesture_scroll = carousel.scrollLeft;
    library_item_carousel_click_blocked = false;
    library_item_carousel_touch = {
      startX: event.touches[0].clientX,
      startScroll: carousel.scrollLeft,
      startIndex: library_item_carousel_index
    };
    carousel.classList.add('is-dragging');
  }, { passive: true });
  carousel.addEventListener('touchmove', function (event: TouchEvent) {
    if(!library_item_carousel_touch || !event.touches.length)
      return;
    if(Math.abs(event.touches[0].clientX - library_item_carousel_touch.startX) > LIBRARY_ITEM_CAROUSEL_CLICK_SLOP)
      library_item_carousel_click_blocked = true;
  }, { passive: true });
  const end_touch = function (event: TouchEvent) {
    if(!library_item_carousel_touch)
      return;
    const touch = event.changedTouches && event.changedTouches[0];
    if(touch && Math.abs(touch.clientX - library_item_carousel_gesture_x) > LIBRARY_ITEM_CAROUSEL_CLICK_SLOP)
      library_item_carousel_click_blocked = true;
    library_item_carousel_touch = null;
    carousel.classList.remove('is-dragging');
    library_item_carousel_schedule_settle();
  };
  carousel.addEventListener('touchend', end_touch);
  carousel.addEventListener('touchcancel', end_touch);
  carousel.addEventListener('wheel', function (event: WheelEvent) {
    const deltaX = event.deltaX;
    const deltaY = event.deltaY;
    if(!deltaX && !deltaY)
      return;
    if(event.deltaMode === 0 && Math.abs(deltaX) >= Math.abs(deltaY))
    {
      library_item_carousel_schedule_settle();
      return;
    }
    const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
    let scale = 1;
    if(event.deltaMode === 1)
      scale = 16;
    else if(event.deltaMode === 2)
      scale = carousel.clientWidth || 1;
    event.preventDefault();
    carousel.scrollLeft += delta * scale;
    library_item_carousel_schedule_settle();
  }, { passive: false });
  carousel.addEventListener('scroll', function () {
    if(!library_item_carousel_drag && !library_item_carousel_touch)
      library_item_carousel_schedule_settle();
  });
  carousel.addEventListener('keydown', function (event: KeyboardEvent) {
    if(event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    {
      event.preventDefault();
      library_item_carousel_goto(library_item_carousel_index + (event.key === 'ArrowRight' ? 1 : -1));
      return;
    }
    if(event.key !== 'Enter' && event.key !== ' ')
      return;
    const target = event.target as HTMLElement | null;
    const card = target && target.closest ? target.closest('.sd-resume-card') as HTMLElement | null : null;
    if(!card || !carousel.contains(card))
      return;
    event.preventDefault();
    const cards = library_item_carousel_cards();
    const index = cards.indexOf(card);
    if(index >= 0 && index !== library_item_carousel_index)
    {
      library_item_carousel_goto(index);
      return;
    }
    void load_library_item_carousel_card(card);
  });

  const prev = document.getElementById('running_item_prev');
  const next = document.getElementById('running_item_next');
  if(prev)
  {
    prev.addEventListener('click', function (event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      library_item_carousel_goto(library_item_carousel_index - 1);
    });
  }
  if(next)
  {
    next.addEventListener('click', function (event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      library_item_carousel_goto(library_item_carousel_index + 1);
    });
  }
  carousel.addEventListener('click', function (event: MouseEvent) {
    if(library_item_carousel_click_blocked)
    {
      event.preventDefault();
      event.stopPropagation();
      library_item_carousel_click_blocked = false;
      return;
    }
    const target = event.target as HTMLElement | null;
    const card = target && target.closest ? target.closest('.sd-resume-card') as HTMLElement | null : null;
    if(!card || !carousel.contains(card))
      return;
    const cards = library_item_carousel_cards();
    const index = cards.indexOf(card);
    if(index >= 0 && index !== library_item_carousel_index)
    {
      event.preventDefault();
      event.stopPropagation();
      library_item_carousel_goto(index);
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void load_library_item_carousel_card(card);
  });
}

function init_library_item_page(): void
{
  bind_library_item_page();
  if(!library_item_global_snapshot)
    library_item_global_snapshot = snapshot_global_library_settings();
  void note_library_item_run(false);
  void refresh_library_item_page();
}
