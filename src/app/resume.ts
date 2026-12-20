/** Best-effort hidden system snapshot so a killed tab can resume where the user left off. */

type SystemResumeRecord = {
  data: Uint8Array;
  screenshot: string;
  created: number;
  media_names: unknown;
  app_title: string;
};

var system_resume_listeners_bound = false;
var system_resume_save_queued = false;
var system_resume_save_running = false;
var system_resume_boot_checked = false;
var system_resume_boot_restoring = false;
var system_resume_boot_active = false;
var system_resume_pause_hide_bound = false;
var system_resume_cached_screenshot = '';
var system_resume_keep_saved_screenshot = false;
var active_running_medium_name = '';

function system_resume_host_ready(): boolean
{
  return typeof wasm_take_user_snapshot === 'function'
    && typeof wasm_loadfile === 'function'
    && typeof wasm_halt === 'function';
}

function system_resume_machine_ready(): boolean
{
  if(!system_resume_host_ready())
    return false;
  try {
    if(typeof required_roms_loaded !== 'undefined' && !required_roms_loaded)
      return false;
  } catch (_e) {}
  return true;
}

function snapshot_bytes_as_u8(the_data: unknown): Uint8Array | null
{
  if(!the_data)
    return null;
  if(the_data instanceof Uint8Array)
    return the_data;
  if(the_data instanceof ArrayBuffer)
    return new Uint8Array(the_data);
  if(ArrayBuffer.isView(the_data))
  {
    const view = the_data as ArrayBufferView;
    return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  }
  return null;
}

/** Decode the thumbnail packed into a .vc64 snapshot into a PNG data URL. */
function screenshot_png_from_snapshot(src_data: Uint8Array): string
{
  if(!src_data || src_data.length < 24)
    return '';
  try {
    const version = String(src_data[4]) + '.' + String(src_data[5]);
    const thumbnail_data = src_data.subarray(version >= '5.1' ? 16 : 8, src_data.length);
    let width = 384;
    let height = 284;
    const full_version = String(src_data[4]) + '.' + String(src_data[5]) + '.' + String(src_data[6]);
    if(full_version.startsWith('3.3'))
    {
      width = 392;
      height = 268;
    }
    else
    {
      width = thumbnail_data[0] + thumbnail_data[1] * 256;
      height = thumbnail_data[4] + thumbnail_data[5] * 256;
    }
    if(!width || !height || width > 2048 || height > 2048)
      return '';
    const tmp = document.createElement('canvas');
    tmp.width = width;
    tmp.height = height;
    const ctx = tmp.getContext('2d');
    if(!ctx)
      return '';
    const imgData = ctx.createImageData(width, height);
    const snapshot_data = new Uint8Array(
      thumbnail_data.buffer,
      thumbnail_data.byteOffset + 8,
      thumbnail_data.byteLength - 8
    );
    imgData.data.set(snapshot_data.subarray(0, imgData.data.length), 0);
    ctx.putImageData(imgData, 0, 0);
    return tmp.toDataURL('image/png');
  } catch (e) {
    console.error('resume screenshot decode failed', e);
    return '';
  }
}

function capture_canvas_screenshot(): string
{
  try {
    const canvas = document.getElementById('canvas') as HTMLCanvasElement | null;
    if(!canvas || typeof canvas.toDataURL !== 'function')
      return '';
    const url = canvas.toDataURL('image/png');
    if(!url || url === 'data:,')
      return '';
    return url;
  } catch (_e) {
    return '';
  }
}

function screenshot_is_blank(url: string): boolean
{
  if(!url || url === 'data:,')
    return true;
  try {
    const img = new Image();
    img.src = url;
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if(!width || !height)
      return false;
    const tmp = document.createElement('canvas');
    tmp.width = width;
    tmp.height = height;
    const ctx = tmp.getContext('2d');
    if(!ctx)
      return false;
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, width, height).data;
    let lit = 0;
    for(let i = 0; i < pixels.length; i += 16)
    {
      if(pixels[i] > 8 || pixels[i + 1] > 8 || pixels[i + 2] > 8)
      {
        lit++;
        if(lit > 8)
          return false;
      }
    }
    return true;
  } catch (_e) {
    return false;
  }
}

function remember_system_resume_screenshot(screenshot: string): void
{
  if(screenshot && !screenshot_is_blank(screenshot))
    system_resume_cached_screenshot = screenshot;
}

function usable_system_resume_screenshot(screenshot: string): string
{
  if(screenshot && !screenshot_is_blank(screenshot))
  {
    remember_system_resume_screenshot(screenshot);
    return screenshot;
  }
  if(system_resume_cached_screenshot && !screenshot_is_blank(system_resume_cached_screenshot))
    return system_resume_cached_screenshot;
  return '';
}

function capture_system_resume_snapshot(): Uint8Array | null
{
  if(!system_resume_machine_ready())
    return null;
  let was_running = false;
  try {
    was_running = typeof running !== 'undefined' ? !!running : false;
  } catch (_e) {}
  if(was_running)
  {
    try { wasm_halt(); } catch (e) { console.error(e); }
  }
  let bytes: Uint8Array | null = null;
  try {
    const snapshot_json = wasm_take_user_snapshot();
    const snap_obj = JSON.parse(snapshot_json);
    const snapshot_buffer = new Uint8Array(Module.HEAPU8.buffer, snap_obj.address, snap_obj.size);
    bytes = snapshot_buffer.slice(0, snap_obj.size);
  } catch (e) {
    console.error('resume snapshot capture failed', e);
  }
  if(was_running)
  {
    try { wasm_run(); } catch (_e) {}
    try { running = true; } catch (_e) {}
  }
  return bytes;
}

async function persist_system_resume_now(): Promise<void>
{
  if(system_resume_boot_restoring)
    return;
  if(!system_resume_machine_ready())
    return;
  const data = capture_system_resume_snapshot();
  if(!data || data.length < 16)
    return;
  let screenshot = '';
  if(system_resume_keep_saved_screenshot)
    screenshot = usable_system_resume_screenshot(system_resume_cached_screenshot);
  if(!screenshot)
    screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
  if(!screenshot)
    screenshot = usable_system_resume_screenshot(capture_canvas_screenshot());
  if(!screenshot || system_resume_keep_saved_screenshot)
  {
    try {
      const previous = await load_system_resume() as SystemResumeRecord | null;
      if(previous && previous.screenshot)
      {
        const saved = usable_system_resume_screenshot(String(previous.screenshot));
        if(saved && (system_resume_keep_saved_screenshot || !screenshot))
          screenshot = saved;
      }
    } catch (_e) {}
  }
  let media_names: unknown = null;
  try {
    if(typeof collect_device_media_names === 'function')
      media_names = collect_device_media_names();
  } catch (_e) {}
  let app_title = '';
  try {
    if(typeof global_apptitle !== 'undefined' && global_apptitle)
      app_title = String(global_apptitle);
  } catch (_e) {}
  try {
    await save_system_resume({
      data: data,
      screenshot: screenshot,
      created: Date.now(),
      media_names: media_names,
      app_title: app_title
    });
  } catch (e) {
    console.error('resume snapshot save failed', e);
  }
}

function request_system_resume_save(_reason?: string): void
{
  if(system_resume_boot_restoring)
    return;
  if(!system_resume_machine_ready())
    return;
  system_resume_save_queued = true;
  if(system_resume_save_running)
    return;
  system_resume_save_running = true;
  void (async () => {
    try {
      while(system_resume_save_queued)
      {
        system_resume_save_queued = false;
        await persist_system_resume_now();
      }
    } finally {
      system_resume_save_running = false;
      if(system_resume_save_queued)
        request_system_resume_save('queued');
    }
  })();
}

function settings_panel_open(): boolean
{
  try {
    if(document.body.classList.contains('menu-panel-open'))
      return true;
  } catch (_e) {}
  try {
    const navbar = document.getElementById('navbar');
    return !!(navbar && navbar.classList.contains('show'));
  } catch (_e) {
    return false;
  }
}

function machine_is_paused(): boolean
{
  try {
    if(typeof running !== 'undefined')
      return !running;
  } catch (_e) {}
  try {
    if(typeof emulator_currently_runs !== 'undefined')
      return !emulator_currently_runs;
  } catch (_e) {}
  return false;
}

function capture_paused_screenshot(): string
{
  const data = capture_system_resume_snapshot();
  if(data && data.length >= 16)
  {
    const from_snap = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
    if(from_snap)
      return from_snap;
  }
  return usable_system_resume_screenshot(capture_canvas_screenshot());
}

const MEDIUM_FILE_EXTENSION = /\.(?:g64|d64|t64|crt|prg|tap|vc64|zip|p00|rom|bin)$/i;

function display_running_medium_name(raw: string): string
{
  let label = String(raw || '').trim();
  try {
    if(typeof basename_media_label === 'function')
      label = basename_media_label(label) || label;
  } catch (_e) {}
  label = String(label || '').trim();
  label = label.replace(MEDIUM_FILE_EXTENSION, '');
  label = label.replace(/_+/g, ' ');
  label = label.replace(/\.(?!\d)/g, ' ');
  label = label.replace(/-{2,}/g, '-');
  label = label.replace(/[ \t]+/g, ' ').trim();
  const letters = label.replace(/[^A-Za-z]/g, '');
  if(letters && (letters === letters.toUpperCase() || letters === letters.toLowerCase()))
  {
    label = label.toLocaleLowerCase('en-GB');
    label = label.replace(/\b(i{1,3}|iv|vi{0,3}|ix|xi{0,3})\b/g, function(token: string)
    {
      return token.toLocaleUpperCase('en-GB');
    });
    label = label.replace(/(^|[\s\-/])([a-z])/g, function(_m: string, sep: string, ch: string)
    {
      return sep + ch.toLocaleUpperCase('en-GB');
    });
  }
  return label;
}

function current_running_medium_name(): string
{
  const names: string[] = [];
  try {
    if(typeof cart_device_name !== 'undefined' && cart_device_name)
      names.push(String(cart_device_name));
  } catch (_e) {}
  try {
    if(typeof drive_disk_names !== 'undefined' && drive_disk_names && drive_disk_names[8])
      names.push(String(drive_disk_names[8]));
  } catch (_e) {}
  try {
    if(typeof tape_device_name !== 'undefined' && tape_device_name)
      names.push(String(tape_device_name));
  } catch (_e) {}
  try {
    if(typeof drive_disk_names !== 'undefined' && drive_disk_names && drive_disk_names[9])
      names.push(String(drive_disk_names[9]));
  } catch (_e) {}
  try {
    if(typeof file_slot_file_name !== 'undefined' && file_slot_file_name)
      names.push(String(file_slot_file_name));
  } catch (_e) {}
  try {
    if(typeof global_apptitle !== 'undefined' && global_apptitle
      && String(global_apptitle) !== 'c64 - start screen')
      names.push(String(global_apptitle));
  } catch (_e) {}
  for(const raw of names)
  {
    let label = raw;
    try {
      if(typeof basename_media_label === 'function')
        label = basename_media_label(raw) || raw;
    } catch (_e) {}
    label = String(label || '').trim();
    if(label)
      return label;
  }
  return '';
}

function update_system_resume_medium_name(): void
{
  const el = document.getElementById('system_resume_medium');
  if(!el)
    return;
  const name = display_running_medium_name(current_running_medium_name());
  if(name)
  {
    el.textContent = name;
    el.removeAttribute('hidden');
  }
  else
  {
    el.textContent = '';
    el.setAttribute('hidden', '');
  }
}

function remember_active_running_medium(name?: string): void
{
  const next = String(name || '').trim();
  if(next)
    active_running_medium_name = next;
}

function insert_file_will_run_medium(): boolean
{
  try {
    if(typeof do_auto_run !== 'undefined' && do_auto_run)
      return true;
  } catch (_e) {}
  try {
    const name = typeof file_slot_file_name !== 'undefined' ? String(file_slot_file_name || '') : '';
    if(name.match(/[.](prg|t64|crt|vc64)$/i))
      return true;
  } catch (_e) {}
  return false;
}

async function archive_running_medium_before_run(): Promise<void>
{
  if(system_resume_boot_restoring)
    return;
  if(!insert_file_will_run_medium())
    return;
  const raw_name = String(active_running_medium_name || '').trim();
  if(!raw_name)
    return;
  if(!system_resume_machine_ready())
    return;
  const data = capture_system_resume_snapshot();
  if(!data || data.length < 16)
    return;
  let screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
  if(!screenshot)
    screenshot = usable_system_resume_screenshot(capture_canvas_screenshot());
  if(!screenshot && system_resume_cached_screenshot)
    screenshot = usable_system_resume_screenshot(system_resume_cached_screenshot);
  let media_names: unknown = null;
  try {
    if(typeof collect_device_media_names === 'function')
      media_names = collect_device_media_names();
  } catch (_e) {}
  let app_title = '';
  try {
    if(typeof global_apptitle !== 'undefined' && global_apptitle)
      app_title = String(global_apptitle);
  } catch (_e) {}
  try {
    await save_medium_run({
      data: data,
      screenshot: screenshot,
      medium_name: raw_name,
      created: Date.now(),
      media_names: media_names,
      app_title: app_title
    });
  } catch (e) {
    console.error('medium run snapshot save failed', e);
  }
}

function medium_run_carousel_step(): number
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return 180;
  const card = carousel.querySelector('.sd-resume-card') as HTMLElement | null;
  if(!card)
    return Math.max(120, Math.round(carousel.clientWidth * 0.8));
  const styles = window.getComputedStyle(carousel);
  const gap = parseFloat(styles.columnGap || styles.gap || '0') || 0;
  return Math.max(80, Math.round(card.getBoundingClientRect().width + gap));
}

function medium_run_carousel_handle_key(key: string): boolean
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel || carousel.hasAttribute('hidden'))
    return false;
  const active = document.activeElement;
  if(!active || (active !== carousel && !carousel.contains(active)))
    return false;
  if(key !== 'ArrowLeft' && key !== 'ArrowRight')
    return false;
  const step = medium_run_carousel_step();
  carousel.scrollBy({ left: key === 'ArrowRight' ? step : -step, behavior: 'smooth' });
  return true;
}

var medium_run_carousel_bound = false;
var medium_run_carousel_drag: { pointerId: number, startX: number, startScroll: number } | null = null;

function bind_medium_run_carousel(): void
{
  if(medium_run_carousel_bound)
    return;
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return;
  medium_run_carousel_bound = true;
  carousel.addEventListener('pointerdown', function (event: PointerEvent) {
    if(event.pointerType === 'touch')
      return;
    if(event.button !== 0)
      return;
    medium_run_carousel_drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: carousel.scrollLeft
    };
    carousel.classList.add('is-dragging');
    event.preventDefault();
  });
  window.addEventListener('pointermove', function (event: PointerEvent) {
    if(!medium_run_carousel_drag || medium_run_carousel_drag.pointerId !== event.pointerId)
      return;
    const dx = event.clientX - medium_run_carousel_drag.startX;
    carousel.scrollLeft = medium_run_carousel_drag.startScroll - dx;
  });
  const end_drag = function (event: PointerEvent) {
    if(!medium_run_carousel_drag || medium_run_carousel_drag.pointerId !== event.pointerId)
      return;
    medium_run_carousel_drag = null;
    carousel.classList.remove('is-dragging');
  };
  window.addEventListener('pointerup', end_drag);
  window.addEventListener('pointercancel', end_drag);
  carousel.addEventListener('wheel', function (event: WheelEvent) {
    if(carousel.hasAttribute('hidden'))
      return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if(!delta)
      return;
    carousel.scrollLeft += delta;
    event.preventDefault();
  }, { passive: false });
}

async function refresh_medium_run_carousel(): Promise<void>
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return;
  bind_medium_run_carousel();
  let rows: any[] = [];
  try {
    if(typeof list_medium_runs === 'function')
      rows = await list_medium_runs();
  } catch (e) {
    console.error('medium run list failed', e);
    rows = [];
  }
  carousel.replaceChildren();
  if(!rows.length)
  {
    carousel.setAttribute('hidden', '');
    return;
  }
  for(const row of rows)
  {
    const card = document.createElement('div');
    card.className = 'sd-resume-card';
    card.setAttribute('role', 'listitem');
    const img = document.createElement('img');
    img.className = 'sd-resume-card-shot';
    img.alt = '';
    if(row && row.screenshot)
      img.src = String(row.screenshot);
    const name = document.createElement('div');
    name.className = 'sd-resume-card-name';
    const raw = row && row.medium_name ? String(row.medium_name) : (row && row.app_title ? String(row.app_title) : '');
    name.textContent = display_running_medium_name(raw);
    card.appendChild(img);
    card.appendChild(name);
    carousel.appendChild(card);
  }
  carousel.removeAttribute('hidden');
}

function show_system_resume_paused_ui(screenshot: string): void
{
  const group = document.getElementById('system_resume_group');
  const img = document.getElementById('system_resume_screenshot') as HTMLImageElement | null;
  if(img && screenshot)
  {
    remember_system_resume_screenshot(screenshot);
    img.src = screenshot;
  }
  update_system_resume_medium_name();
  if(!active_running_medium_name)
  {
    try {
      if(typeof global_apptitle !== 'undefined' && global_apptitle
        && String(global_apptitle) !== 'c64 - start screen')
        remember_active_running_medium(String(global_apptitle));
    } catch (_e) {}
  }
  if(group)
    group.removeAttribute('hidden');
  system_resume_boot_active = true;
  void refresh_medium_run_carousel();
}

function hide_system_resume_paused_ui(): void
{
  const group = document.getElementById('system_resume_group');
  if(group)
    group.setAttribute('hidden', '');
  system_resume_boot_active = false;
  system_resume_keep_saved_screenshot = false;
}

/** Show the System paused screenshot while Settings is open and the machine is paused. */
function sync_paused_system_ui(): void
{
  if(system_resume_boot_restoring)
    return;
  if(settings_panel_open() && machine_is_paused() && system_resume_machine_ready())
  {
    let screenshot = '';
    if(system_resume_keep_saved_screenshot)
      screenshot = usable_system_resume_screenshot(system_resume_cached_screenshot);
    if(!screenshot)
      screenshot = capture_paused_screenshot();
    show_system_resume_paused_ui(screenshot);
    return;
  }
  if(!machine_is_paused() || !settings_panel_open())
    hide_system_resume_paused_ui();
}

function open_settings_on_system_panel(): void
{
  try {
    if(typeof steamos_show_section === 'function')
      steamos_show_section('system');
  } catch (e) {
    console.error(e);
  }
  try {
    $('#navbar').collapse('show');
  } catch (e) {
    console.error(e);
  }
}

function snapshot_version_ok(data: Uint8Array): boolean
{
  if(!data || data.length < 8)
    return false;
  const version = String(data[4]) + '.' + String(data[5]) + '.' + String(data[6]);
  const compat = typeof snapshot_compat_version !== 'undefined'
    ? String(snapshot_compat_version)
    : '5.1.3';
  return version.startsWith(compat);
}

async function try_restore_system_resume(): Promise<boolean>
{
  let record: SystemResumeRecord | null = null;
  try {
    record = (await load_system_resume()) as SystemResumeRecord | null;
  } catch (e) {
    console.error('resume snapshot load failed', e);
    return false;
  }
  const data = snapshot_bytes_as_u8(record && record.data);
  if(!record || !data || !snapshot_version_ok(data))
    return false;

  system_resume_boot_restoring = true;
  try {
    try {
      if(typeof running !== 'undefined' && running)
        wasm_halt();
    } catch (_e) {}
    try {
      if(typeof arm_state_media_names === 'function')
        arm_state_media_names(record.media_names);
    } catch (_e) {}
    wasm_loadfile('system-resume.vc64', data, data.length);
    try {
      if(typeof sync_ui_after_state_load === 'function')
        sync_ui_after_state_load();
    } catch (e) {
      console.error(e);
    }
    try { wasm_halt(); } catch (_e) {}
    try { running = false; } catch (_e) {}
    if(record.app_title)
    {
      try { global_apptitle = record.app_title; } catch (_e) {}
    }
    let screenshot = record.screenshot ? String(record.screenshot) : '';
    remember_system_resume_screenshot(screenshot);
    screenshot = usable_system_resume_screenshot(screenshot);
    if(!screenshot)
      screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
    system_resume_keep_saved_screenshot = !!screenshot;
    try {
      remember_active_running_medium(record.app_title || current_running_medium_name());
    } catch (_e) {}
    show_system_resume_paused_ui(screenshot);
    open_settings_on_system_panel();
    return true;
  } catch (e) {
    console.error('resume snapshot restore failed', e);
    return false;
  } finally {
    system_resume_boot_restoring = false;
  }
}

async function handle_run_for_resume(): Promise<void>
{
  if(!system_resume_boot_checked)
  {
    system_resume_boot_checked = true;
    const restored = await try_restore_system_resume();
    if(restored)
      return;
  }
  try {
    if(typeof restore_device_mounts === 'function')
      await restore_device_mounts();
  } catch (e) {
    console.error(e);
  }
}

function resume_from_paused_screenshot(): void
{
  try {
    $('#navbar').collapse('hide');
  } catch (e) {
    console.error(e);
  }
}

function bind_system_resume_pause_hide(): void
{
  if(system_resume_pause_hide_bound)
    return;
  system_resume_pause_hide_bound = true;
  try {
    const hit = document.getElementById('system_resume_hit');
    if(hit)
    {
      hit.addEventListener('click', function (event: Event) {
        event.preventDefault();
        resume_from_paused_screenshot();
      });
      hit.addEventListener('keydown', function (event: KeyboardEvent) {
        if(event.key === 'Enter' || event.key === ' ')
        {
          event.preventDefault();
          resume_from_paused_screenshot();
        }
      });
    }
  } catch (e) {
    console.error(e);
  }
  try {
    $('#navbar').on('hide.bs.collapse.systemResume', function () {
      hide_system_resume_paused_ui();
    });
    $('#navbar').on('show.bs.collapse.systemResume', function () {
      request_system_resume_save('pause');
      try { sync_paused_system_ui(); } catch (e) { console.error(e); }
    });
    $('#navbar').on('shown.bs.collapse.systemResume', function () {
      try { sync_paused_system_ui(); } catch (e) { console.error(e); }
    });
  } catch (e) {
    console.error(e);
  }
}

function init_system_resume(): void
{
  if(system_resume_listeners_bound)
    return;
  system_resume_listeners_bound = true;

  const save_if_leaving = (reason: string) => {
    request_system_resume_save(reason);
  };

  window.addEventListener('pagehide', () => { save_if_leaving('pagehide'); });
  window.addEventListener('freeze', () => { save_if_leaving('freeze'); });
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden')
      save_if_leaving('visibility');
  });
  window.addEventListener('blur', () => { save_if_leaving('blur'); });

  bind_system_resume_pause_hide();
  bind_medium_run_carousel();
}
