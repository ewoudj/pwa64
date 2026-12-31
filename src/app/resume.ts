/** Best-effort hidden system snapshot so a killed tab can resume where the user left off. */

type SystemResumeRecord = {
  data: Uint8Array;
  screenshot: string;
  created: number;
  media_names: unknown;
  app_title: string;
  medium_name?: string;
  run_duration_ms?: number;
};

type RunningSavedInstance = {
  kind: 'system' | 'medium';
  id: number | string | null;
  created: number;
  screenshot: string;
  data: Uint8Array | null;
  medium_name: string;
  app_title: string;
  media_names: unknown;
  run_duration_ms?: number;
};

var system_resume_listeners_bound = false;
var system_resume_save_queued = false;
var system_resume_save_running = false;
var system_resume_capture_running = false;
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

function pixels_are_blank(pixels: Uint8ClampedArray): boolean
{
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
}

function canvas_frame_is_blank(canvas: HTMLCanvasElement): boolean
{
  try {
    if(!canvas.width || !canvas.height)
      return true;
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    const ctx = tmp.getContext('2d');
    if(!ctx)
      return false;
    ctx.drawImage(canvas, 0, 0);
    return pixels_are_blank(ctx.getImageData(0, 0, tmp.width, tmp.height).data);
  } catch (_e) {
    return false;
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
    return pixels_are_blank(ctx.getImageData(0, 0, width, height).data);
  } catch (_e) {
    return false;
  }
}

function capture_ready_canvas_screenshot(): string
{
  try {
    const canvas = document.getElementById('canvas') as HTMLCanvasElement | null;
    if(!canvas || canvas_frame_is_blank(canvas))
      return '';
    return capture_canvas_screenshot();
  } catch (_e) {
    return '';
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
  // wasm_halt raises MSG_PAUSE on a later microtask. Ignore save requests
  // until that pause message has been handled, so capture cannot nest.
  system_resume_capture_running = true;
  try {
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
  } finally {
    // MSG_PAUSE from the capture halt is queued as a microtask, so keep the
    // guard until that message has had a chance to run.
    queueMicrotask(function () {
      system_resume_capture_running = false;
    });
  }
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
      app_title: app_title,
      medium_name: current_running_medium_name(),
      run_duration_ms: typeof library_item_current_run_duration_ms === 'function'
        ? library_item_current_run_duration_ms()
        : undefined
    });
    if(settings_panel_open())
      void refresh_running_section();
  } catch (e) {
    console.error('resume snapshot save failed', e);
  }
}

function request_system_resume_save(_reason?: string): void
{
  if(system_resume_boot_restoring || system_resume_capture_running)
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

function display_running_medium_name(raw: string): string
{
  let label = String(raw || '').trim();
  try {
    if(typeof basename_media_label === 'function')
      label = basename_media_label(label) || label;
  } catch (_e) {}
  label = String(label || '').trim();
  label = label.replace(/\.(?:g64|d64|t64|crt|prg|tap|vc64|zip|p00|rom|bin)$/i, '');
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
  const active = String(active_running_medium_name || '').trim();
  if(active)
    return active;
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
  refresh_running_chrome();
}

function remember_active_running_medium(name?: string, count_play: boolean = true): void
{
  const next = String(name || '').trim();
  if(next)
    active_running_medium_name = next;
  refresh_running_chrome();
  try {
    if(typeof note_library_item_run === 'function')
      void note_library_item_run(count_play);
  } catch (e) {
    console.error(e);
  }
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

async function archive_running_medium_now(): Promise<void>
{
  if(system_resume_boot_restoring)
    return;
  const raw_name = String(active_running_medium_name || '').trim();
  if(!raw_name)
    return;
  if(!system_resume_machine_ready())
    return;
  const data = capture_system_resume_snapshot();
  if(!data || data.length < 16)
    return;
  let screenshot = capture_ready_canvas_screenshot();
  if(!screenshot)
    screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
  if(!screenshot)
    screenshot = usable_system_resume_screenshot(capture_canvas_screenshot());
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
      app_title: app_title,
      run_duration_ms: typeof library_item_current_run_duration_ms === 'function'
        ? library_item_current_run_duration_ms()
        : undefined
    });
  } catch (e) {
    console.error('medium run snapshot save failed', e);
  }
}

async function archive_running_medium_before_run(): Promise<void>
{
  if(system_resume_boot_restoring)
    return;
  if(!insert_file_will_run_medium())
    return;
  await archive_running_medium_now();
}

var medium_run_carousel_index = 0;
var medium_run_carousel_bound = false;
var medium_run_carousel_pointer_scroll = false;
var medium_run_carousel_drag: { pointerId: number, startX: number, startScroll: number, pointerType: string, startIndex: number } | null = null;
var medium_run_carousel_touch: { startX: number, startY: number, startScroll: number, startIndex: number } | null = null;
var medium_run_carousel_click_blocked = false;
var medium_run_carousel_gesture_x = 0;
var medium_run_carousel_gesture_scroll = 0;
var medium_run_carousel_settle_timer = 0;
var medium_run_carousel_settle_start_scroll: number | null = null;
var medium_run_carousel_settle_start_index: number | null = null;
var medium_run_restore_running = false;
const MEDIUM_RUN_CAROUSEL_CLICK_SLOP = 8;
const MEDIUM_RUN_CAROUSEL_SETTLE_MS = 140;

function medium_run_carousel_cancel_settle(clearGesture?: boolean): void
{
  if(medium_run_carousel_settle_timer)
  {
    clearTimeout(medium_run_carousel_settle_timer);
    medium_run_carousel_settle_timer = 0;
  }
  if(clearGesture)
  {
    medium_run_carousel_settle_start_scroll = null;
    medium_run_carousel_settle_start_index = null;
  }
}

function medium_run_carousel_begin_gesture(clientX: number, scrollLeft: number): void
{
  medium_run_carousel_cancel_settle(true);
  medium_run_carousel_click_blocked = false;
  medium_run_carousel_gesture_x = clientX;
  medium_run_carousel_gesture_scroll = scrollLeft;
}

function medium_run_carousel_mark_moved(dx: number): void
{
  if(Math.abs(dx) > MEDIUM_RUN_CAROUSEL_CLICK_SLOP)
    medium_run_carousel_click_blocked = true;
}

function medium_run_carousel_finish_gesture(clientX: number, scrollLeft: number): void
{
  medium_run_carousel_mark_moved(clientX - medium_run_carousel_gesture_x);
  if(Math.abs(scrollLeft - medium_run_carousel_gesture_scroll) > MEDIUM_RUN_CAROUSEL_CLICK_SLOP)
    medium_run_carousel_click_blocked = true;
}

function medium_run_carousel_cards(): HTMLElement[]
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return [];
  return Array.prototype.slice.call(carousel.querySelectorAll('.sd-resume-card'));
}

function medium_run_carousel_aspect(): number
{
  const img = document.getElementById('system_resume_screenshot') as HTMLImageElement | null;
  if(img && img.naturalWidth && img.naturalHeight)
    return img.naturalWidth / img.naturalHeight;
  return 384 / 272;
}

function medium_run_home_content_height(): number
{
  const content = document.querySelector('.sd-content') as HTMLElement | null;
  if(content && content.clientHeight)
    return content.clientHeight;
  return window.innerHeight || 0;
}

function layout_medium_run_carousel(): void
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return;
  const availW = carousel.clientWidth || carousel.getBoundingClientRect().width;
  if(!availW)
    return;
  const aspect = medium_run_carousel_aspect();
  const homeH = medium_run_home_content_height();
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

function medium_run_carousel_target_scroll(index: number): number
{
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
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

function medium_run_carousel_nearest_index(): number
{
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
  if(!carousel || !cards.length)
    return 0;
  const scroll = carousel.scrollLeft;
  let best = 0;
  let bestDist = Infinity;
  for(let i = 0; i < cards.length; i++)
  {
    const dist = Math.abs(medium_run_carousel_target_scroll(i) - scroll);
    if(dist < bestDist)
    {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

function medium_run_carousel_update_nav(): void
{
  const prev = document.getElementById('system_resume_prev') as HTMLButtonElement | null;
  const next = document.getElementById('system_resume_next') as HTMLButtonElement | null;
  const cards = medium_run_carousel_cards();
  const last = Math.max(0, cards.length - 1);
  if(prev)
    prev.disabled = medium_run_carousel_index <= 0 || !cards.length;
  if(next)
    next.disabled = medium_run_carousel_index >= last || !cards.length;
}

function medium_run_carousel_settle(): void
{
  const startScroll = medium_run_carousel_settle_start_scroll;
  const startIndex = medium_run_carousel_settle_start_index;
  medium_run_carousel_cancel_settle(true);
  if(medium_run_carousel_drag || medium_run_carousel_touch)
    return;
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
  if(!carousel || !cards.length)
    return;
  let index = medium_run_carousel_nearest_index();
  if(startScroll != null && startIndex != null)
  {
    const delta = carousel.scrollLeft - startScroll;
    if(Math.abs(delta) >= 36 && index === startIndex)
      index = startIndex + (delta > 0 ? 1 : -1);
  }
  if(index < 0)
    index = 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  const target = medium_run_carousel_target_scroll(index);
  if(Math.abs(carousel.scrollLeft - target) < 3)
  {
    medium_run_carousel_set_active(index);
    return;
  }
  medium_run_carousel_goto(index);
}

function medium_run_carousel_schedule_settle(startScroll?: number, startIndex?: number): void
{
  if(startScroll != null && startIndex != null)
  {
    medium_run_carousel_settle_start_scroll = startScroll;
    medium_run_carousel_settle_start_index = startIndex;
  }
  if(medium_run_carousel_settle_timer)
    clearTimeout(medium_run_carousel_settle_timer);
  medium_run_carousel_settle_timer = window.setTimeout(function () {
    medium_run_carousel_settle_timer = 0;
    medium_run_carousel_settle();
  }, MEDIUM_RUN_CAROUSEL_SETTLE_MS);
}

function medium_run_carousel_set_active(index: number): void
{
  const cards = medium_run_carousel_cards();
  if(!cards.length)
    return;
  if(index < 0)
    index = 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  medium_run_carousel_index = index;
  for(let i = 0; i < cards.length; i++)
  {
    const on = i === index;
    cards[i].classList.toggle('is-active', on);
    if(on)
      cards[i].setAttribute('aria-current', 'true');
    else
      cards[i].removeAttribute('aria-current');
  }
  medium_run_carousel_update_nav();
  sync_home_window_background();
}

var home_window_bg_front = 0;
var home_window_bg_src = '';
var home_window_bg_timer = 0;

function home_window_background_root(): HTMLElement | null
{
  const navbar = document.getElementById('navbar');
  if(!navbar)
    return null;
  let root = document.getElementById('sd_home_bg');
  if(root)
    return root;
  root = document.createElement('div');
  root.id = 'sd_home_bg';
  root.className = 'sd-home-bg';
  root.setAttribute('aria-hidden', 'true');
  root.hidden = true;
  for(let i = 0; i < 2; i++)
  {
    const layer = document.createElement('div');
    layer.className = 'sd-home-bg-layer';
    root.appendChild(layer);
  }
  navbar.insertBefore(root, navbar.firstChild);
  return root;
}

function home_window_background_layers(root: HTMLElement): HTMLElement[]
{
  return Array.prototype.slice.call(root.querySelectorAll('.sd-home-bg-layer'));
}

function medium_run_carousel_active_screenshot(): string
{
  const cards = medium_run_carousel_cards();
  const card = cards[medium_run_carousel_index];
  if(!card)
    return '';
  const img = card.querySelector('img') as HTMLImageElement | null;
  if(!img)
    return '';
  return String(img.currentSrc || img.src || '');
}

function hide_home_window_background(): void
{
  const navbar = document.getElementById('navbar');
  const root = document.getElementById('sd_home_bg');
  if(home_window_bg_timer)
  {
    clearTimeout(home_window_bg_timer);
    home_window_bg_timer = 0;
  }
  home_window_bg_src = '';
  home_window_bg_front = 0;
  if(navbar)
    navbar.classList.remove('sd-home-bg-on');
  if(!root)
    return;
  root.hidden = true;
  const layers = home_window_background_layers(root);
  for(let i = 0; i < layers.length; i++)
  {
    layers[i].classList.remove('is-front');
    layers[i].style.backgroundImage = '';
  }
}

function set_home_window_background(src: string): void
{
  const navbar = document.getElementById('navbar');
  const root = home_window_background_root();
  if(!navbar || !root)
    return;
  if(!src)
  {
    hide_home_window_background();
    return;
  }
  root.hidden = false;
  navbar.classList.add('sd-home-bg-on');
  if(src === home_window_bg_src)
    return;
  const layers = home_window_background_layers(root);
  if(layers.length < 2)
    return;
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const next = home_window_bg_src ? 1 - home_window_bg_front : home_window_bg_front;
  const incoming = layers[next];
  const outgoing = layers[home_window_bg_front];
  incoming.style.backgroundImage = 'url(' + JSON.stringify(src) + ')';
  if(!home_window_bg_src || reduce || incoming === outgoing)
  {
    incoming.classList.add('is-front');
    if(outgoing !== incoming)
    {
      outgoing.classList.remove('is-front');
      outgoing.style.backgroundImage = '';
    }
    home_window_bg_front = next;
    home_window_bg_src = src;
    return;
  }
  incoming.classList.add('is-front');
  outgoing.classList.remove('is-front');
  home_window_bg_front = next;
  home_window_bg_src = src;
  if(home_window_bg_timer)
    clearTimeout(home_window_bg_timer);
  home_window_bg_timer = window.setTimeout(function () {
    home_window_bg_timer = 0;
    outgoing.style.backgroundImage = '';
  }, 500);
}

function sync_home_window_background(): void
{
  const group = document.getElementById('system_resume_group');
  if(!group || group.hasAttribute('hidden'))
  {
    hide_home_window_background();
    return;
  }
  set_home_window_background(medium_run_carousel_active_screenshot());
}

function medium_run_carousel_card_layout(card: HTMLElement): { left: number, right: number, width: number }
{
  const cardRect = card.getBoundingClientRect();
  const width = card.offsetWidth || cardRect.width;
  const centre = (cardRect.left + cardRect.right) / 2;
  return { left: centre - width / 2, right: centre + width / 2, width: width };
}

function medium_run_carousel_card_fully_visible(card: HTMLElement, carousel: HTMLElement): boolean
{
  const layout = medium_run_carousel_card_layout(card);
  const view = carousel.getBoundingClientRect();
  return layout.left >= view.left - 1 && layout.right <= view.right + 1
    && layout.width > 0;
}

function medium_run_carousel_card_visible(card: HTMLElement, carousel: HTMLElement): boolean
{
  const layout = medium_run_carousel_card_layout(card);
  const view = carousel.getBoundingClientRect();
  return layout.right > view.left + 1 && layout.left < view.right - 1;
}

function medium_run_carousel_rightmost_fully_visible(): number
{
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
  if(!carousel || !cards.length)
    return 0;
  let best = -1;
  let bestRight = -Infinity;
  for(let i = 0; i < cards.length; i++)
  {
    if(!medium_run_carousel_card_fully_visible(cards[i], carousel))
      continue;
    const right = medium_run_carousel_card_layout(cards[i]).right;
    if(right >= bestRight)
    {
      bestRight = right;
      best = i;
    }
  }
  if(best >= 0)
    return best;
  let fallback = medium_run_carousel_index;
  let fallbackVisible = -1;
  let fallbackRight = -Infinity;
  const view = carousel.getBoundingClientRect();
  for(let i = 0; i < cards.length; i++)
  {
    const layout = medium_run_carousel_card_layout(cards[i]);
    const visible = Math.max(0, Math.min(layout.right, view.right) - Math.max(layout.left, view.left));
    if(visible > fallbackVisible + 0.5 || (Math.abs(visible - fallbackVisible) <= 0.5 && layout.right >= fallbackRight))
    {
      fallbackVisible = visible;
      fallbackRight = layout.right;
      fallback = i;
    }
  }
  return fallback;
}

function medium_run_carousel_sync_active_from_view(): void
{
  if(!medium_run_carousel_pointer_scroll)
    return;
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
  if(!carousel || !cards.length)
    return;
  const active = cards[medium_run_carousel_index];
  if(active && medium_run_carousel_card_fully_visible(active, carousel))
    return;
  const next = medium_run_carousel_rightmost_fully_visible();
  const nextCard = cards[next];
  if(nextCard && medium_run_carousel_card_fully_visible(nextCard, carousel))
  {
    medium_run_carousel_set_active(next);
    return;
  }
  if(active && medium_run_carousel_card_visible(active, carousel))
    return;
  medium_run_carousel_set_active(next);
}

function medium_run_carousel_goto(index: number, smooth?: boolean): void
{
  const carousel = document.getElementById('system_resume_carousel');
  const cards = medium_run_carousel_cards();
  if(!carousel || !cards.length)
    return;
  if(index < 0)
    index = 0;
  if(index > cards.length - 1)
    index = cards.length - 1;
  medium_run_carousel_cancel_settle(true);
  medium_run_carousel_pointer_scroll = false;
  medium_run_carousel_set_active(index);
  const left = medium_run_carousel_target_scroll(index);
  carousel.scrollTo({ left: left, behavior: smooth === false ? 'auto' : 'smooth' });
}

function medium_run_carousel_handle_key(key: string): boolean
{
  const group = document.getElementById('system_resume_group');
  const carousel = document.getElementById('system_resume_carousel');
  if(!group || group.hasAttribute('hidden') || !carousel)
    return false;
  const active = document.activeElement;
  if(!active || (active !== carousel && !carousel.contains(active)))
    return false;
  if(key !== 'ArrowLeft' && key !== 'ArrowRight')
    return false;
  medium_run_carousel_goto(medium_run_carousel_index + (key === 'ArrowRight' ? 1 : -1));
  return true;
}

function bind_medium_run_carousel(): void
{
  if(medium_run_carousel_bound)
    return;
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return;
  medium_run_carousel_bound = true;
  const img = document.getElementById('system_resume_screenshot') as HTMLImageElement | null;
  if(img)
  {
    img.addEventListener('load', function () {
      layout_medium_run_carousel();
      medium_run_carousel_goto(medium_run_carousel_index, false);
      sync_home_window_background();
    });
  }
  window.addEventListener('resize', function () {
    layout_medium_run_carousel();
    medium_run_carousel_goto(medium_run_carousel_index, false);
  });
  carousel.addEventListener('pointerdown', function (event: PointerEvent) {
    if(event.pointerType === 'touch')
      return;
    if(event.button !== 0)
      return;
    medium_run_carousel_begin_gesture(event.clientX, carousel.scrollLeft);
    medium_run_carousel_drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: carousel.scrollLeft,
      pointerType: event.pointerType,
      startIndex: medium_run_carousel_index
    };
    carousel.classList.add('is-dragging');
    medium_run_carousel_pointer_scroll = true;
  });
  window.addEventListener('pointermove', function (event: PointerEvent) {
    if(!medium_run_carousel_drag || medium_run_carousel_drag.pointerId !== event.pointerId)
      return;
    const dx = event.clientX - medium_run_carousel_drag.startX;
    medium_run_carousel_mark_moved(dx);
    carousel.scrollLeft = medium_run_carousel_drag.startScroll - dx;
    medium_run_carousel_sync_active_from_view();
  });
  const end_drag = function (event: PointerEvent) {
    if(!medium_run_carousel_drag || medium_run_carousel_drag.pointerId !== event.pointerId)
      return;
    const startScroll = medium_run_carousel_drag.startScroll;
    const startIndex = medium_run_carousel_drag.startIndex;
    medium_run_carousel_finish_gesture(event.clientX, carousel.scrollLeft);
    medium_run_carousel_drag = null;
    carousel.classList.remove('is-dragging');
    medium_run_carousel_pointer_scroll = true;
    medium_run_carousel_sync_active_from_view();
    medium_run_carousel_schedule_settle(startScroll, startIndex);
  };
  window.addEventListener('pointerup', end_drag);
  window.addEventListener('pointercancel', end_drag);
  carousel.addEventListener('touchstart', function (event: TouchEvent) {
    if(!event.touches.length)
      return;
    medium_run_carousel_begin_gesture(event.touches[0].clientX, carousel.scrollLeft);
    medium_run_carousel_touch = {
      startX: event.touches[0].clientX,
      startY: event.touches[0].clientY,
      startScroll: carousel.scrollLeft,
      startIndex: medium_run_carousel_index
    };
    carousel.classList.add('is-dragging');
    medium_run_carousel_pointer_scroll = true;
  }, { passive: true });
  carousel.addEventListener('touchmove', function (event: TouchEvent) {
    if(!medium_run_carousel_touch || !event.touches.length)
      return;
    const dx = event.touches[0].clientX - medium_run_carousel_touch.startX;
    medium_run_carousel_mark_moved(dx);
  }, { passive: true });
  const end_touch = function (event: TouchEvent) {
    if(!medium_run_carousel_touch)
      return;
    const touch = event.changedTouches && event.changedTouches[0];
    const startScroll = medium_run_carousel_touch.startScroll;
    const startIndex = medium_run_carousel_touch.startIndex;
    medium_run_carousel_finish_gesture(touch ? touch.clientX : medium_run_carousel_touch.startX, carousel.scrollLeft);
    medium_run_carousel_touch = null;
    carousel.classList.remove('is-dragging');
    medium_run_carousel_pointer_scroll = true;
    medium_run_carousel_sync_active_from_view();
    medium_run_carousel_schedule_settle(startScroll, startIndex);
  };
  carousel.addEventListener('touchend', end_touch);
  carousel.addEventListener('touchcancel', end_touch);
  carousel.addEventListener('wheel', function (event: WheelEvent) {
    const deltaX = event.deltaX;
    const deltaY = event.deltaY;
    if(!deltaX && !deltaY)
      return;
    medium_run_carousel_pointer_scroll = true;
    if(medium_run_carousel_settle_start_scroll == null)
      medium_run_carousel_schedule_settle(carousel.scrollLeft, medium_run_carousel_index);
    // Pixel trackpad pans: let the browser scroll natively during the gesture.
    if(event.deltaMode === 0 && Math.abs(deltaX) >= Math.abs(deltaY))
    {
      medium_run_carousel_schedule_settle();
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
    medium_run_carousel_sync_active_from_view();
    medium_run_carousel_schedule_settle();
  }, { passive: false });
  carousel.addEventListener('scroll', function () {
    medium_run_carousel_sync_active_from_view();
    if(medium_run_carousel_pointer_scroll && !medium_run_carousel_drag && !medium_run_carousel_touch)
      medium_run_carousel_schedule_settle();
  });
  const prev = document.getElementById('system_resume_prev');
  const next = document.getElementById('system_resume_next');
  if(prev && prev.dataset.bound !== '1')
  {
    prev.dataset.bound = '1';
    prev.addEventListener('click', function (event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      medium_run_carousel_cancel_settle(true);
      medium_run_carousel_goto(medium_run_carousel_index - 1);
    });
  }
  if(next && next.dataset.bound !== '1')
  {
    next.dataset.bound = '1';
    next.addEventListener('click', function (event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      medium_run_carousel_cancel_settle(true);
      medium_run_carousel_goto(medium_run_carousel_index + 1);
    });
  }
  medium_run_carousel_update_nav();
  carousel.addEventListener('click', function (event: MouseEvent) {
    medium_run_carousel_mark_moved(event.clientX - medium_run_carousel_gesture_x);
    if(medium_run_carousel_click_blocked)
    {
      event.preventDefault();
      event.stopPropagation();
      medium_run_carousel_click_blocked = false;
      return;
    }
    const target = event.target as HTMLElement | null;
    const card = target && target.closest ? target.closest('.sd-resume-card-prev') as HTMLElement | null : null;
    if(!card || !carousel.contains(card))
      return;
    const id = card.getAttribute('data-medium-run-id');
    if(id == null || id === '')
      return;
    event.preventDefault();
    event.stopPropagation();
    void restore_medium_run_from_carousel(id);
  });
}

var medium_run_carousel_refresh_id = 0;

async function refresh_medium_run_carousel(): Promise<void>
{
  const carousel = document.getElementById('system_resume_carousel');
  if(!carousel)
    return;
  bind_medium_run_carousel();
  const refresh_id = ++medium_run_carousel_refresh_id;
  let rows: any[] = [];
  try {
    if(typeof list_medium_runs === 'function')
      rows = await list_medium_runs();
  } catch (e) {
    console.error('medium run list failed', e);
    rows = [];
  }
  if(refresh_id !== medium_run_carousel_refresh_id)
    return;
  carousel.querySelectorAll('.sd-resume-card-prev').forEach(function (card) {
    card.remove();
  });
  for(const row of rows)
  {
    const card = document.createElement('div');
    card.className = 'sd-resume-card sd-resume-card-prev';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    if(row && row.id != null)
      card.setAttribute('data-medium-run-id', String(row.id));
    const raw = row && row.medium_name ? String(row.medium_name) : (row && row.app_title ? String(row.app_title) : '');
    const label = display_running_medium_name(raw);
    card.setAttribute('aria-label', label ? ('Start ' + label) : 'Start previously run software');
    const shot = document.createElement('div');
    shot.className = 'sd-resume-paused';
    const img = document.createElement('img');
    img.className = 'sd-resume-card-shot';
    img.alt = '';
    img.draggable = false;
    if(row && row.screenshot)
      img.src = String(row.screenshot);
    const play = document.createElement('span');
    play.className = 'sd-resume-play';
    play.setAttribute('aria-hidden', 'true');
    play.innerHTML = '<svg viewBox="0 0 24 24" focusable="false"><path d="M8.34 5.8v12.4L19.2 12Z"/></svg>';
    shot.appendChild(img);
    shot.appendChild(play);
    const name = document.createElement('div');
    name.className = 'sd-resume-card-name';
    name.textContent = label;
    card.appendChild(shot);
    card.appendChild(name);
    card.addEventListener('keydown', function (event: KeyboardEvent) {
      if(event.key !== 'Enter' && event.key !== ' ')
        return;
      event.preventDefault();
      const id = card.getAttribute('data-medium-run-id');
      if(id == null || id === '')
        return;
      void restore_medium_run_from_carousel(id);
    });
    carousel.appendChild(card);
  }
  layout_medium_run_carousel();
  medium_run_carousel_index = 0;
  medium_run_carousel_goto(0, false);
}

function medium_run_store_id(raw: string): number | string
{
  return /^\d+$/.test(raw) ? Number(raw) : raw;
}

async function restore_medium_run_from_carousel(raw_id: string): Promise<void>
{
  if(medium_run_restore_running || system_resume_boot_restoring)
    return;
  medium_run_restore_running = true;
  try {
    const id = medium_run_store_id(String(raw_id || ''));
    let record: any = null;
    try {
      if(typeof load_medium_run === 'function')
        record = await load_medium_run(id);
    } catch (e) {
      console.error('medium run load failed', e);
      return;
    }
    const data = snapshot_bytes_as_u8(record && record.data);
    if(!record || !data || !snapshot_version_ok(data))
      return;
    try {
      await archive_running_medium_now();
    } catch (e) {
      console.error('medium run archive before restore failed', e);
    }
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
      wasm_loadfile('medium-run.vc64', data, data.length);
      try {
        if(typeof sync_ui_after_state_load === 'function')
          sync_ui_after_state_load();
      } catch (e) {
        console.error(e);
      }
      const restored_name = String(record.medium_name || record.app_title || '').trim();
      if(record.app_title)
      {
        try { global_apptitle = record.app_title; } catch (_e) {}
      }
      else if(restored_name)
      {
        try { global_apptitle = restored_name; } catch (_e) {}
      }
      remember_active_running_medium(restored_name, false);
      try {
        if(typeof delete_medium_run === 'function')
          await delete_medium_run(id);
      } catch (e) {
        console.error('medium run delete after restore failed', e);
      }
      let screenshot = record.screenshot ? String(record.screenshot) : '';
      remember_system_resume_screenshot(screenshot);
      screenshot = usable_system_resume_screenshot(screenshot);
      if(!screenshot)
        screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
      system_resume_keep_saved_screenshot = !!screenshot;
      show_system_resume_paused_ui(screenshot);
      await refresh_medium_run_carousel();
    } catch (e) {
      console.error('medium run restore failed', e);
      return;
    } finally {
      system_resume_boot_restoring = false;
    }
    resume_from_paused_screenshot();
    request_system_resume_save('medium-run-restore');
  } finally {
    medium_run_restore_running = false;
  }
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
        remember_active_running_medium(String(global_apptitle), false);
    } catch (_e) {}
  }
  if(group)
    group.removeAttribute('hidden');
  system_resume_boot_active = true;
  void refresh_medium_run_carousel();
  void refresh_running_section();
}

function hide_system_resume_paused_ui(): void
{
  const group = document.getElementById('system_resume_group');
  if(group)
    group.setAttribute('hidden', '');
  system_resume_boot_active = false;
  system_resume_keep_saved_screenshot = false;
  hide_home_window_background();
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

function open_settings_on_running_panel(): void
{
  try {
    if(typeof clear_library_item_view === 'function')
      clear_library_item_view();
  } catch (e) {
    console.error(e);
  }
  try {
    if(typeof steamos_show_section === 'function')
      steamos_show_section('running');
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
      remember_active_running_medium(record.app_title || current_running_medium_name(), false);
    } catch (_e) {}
    show_system_resume_paused_ui(screenshot);
    open_settings_on_running_panel();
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
        if(medium_run_carousel_click_blocked)
        {
          event.stopPropagation();
          medium_run_carousel_click_blocked = false;
          return;
        }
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
      try { refresh_running_chrome(); } catch (e) { console.error(e); }
      try {
        if(typeof clear_library_item_view === 'function')
          clear_library_item_view();
      } catch (e) { console.error(e); }
      try {
        if(typeof steamos_show_section === 'function')
          steamos_show_section('running');
      } catch (e) { console.error(e); }
      try { sync_paused_system_ui(); } catch (e) { console.error(e); }
    });
    $('#navbar').on('shown.bs.collapse.systemResume', function () {
      try { sync_paused_system_ui(); } catch (e) { console.error(e); }
      try { void refresh_running_section(); } catch (e) { console.error(e); }
    });
  } catch (e) {
    console.error(e);
  }
}

var running_section_bound = false;
var running_section_refresh_id = 0;
var running_saved_instance: RunningSavedInstance | null = null;

function running_medium_title(): string
{
  return display_running_medium_name(current_running_medium_name());
}

function running_section_label(): string
{
  return running_medium_title() || 'Game';
}

function resume_button_label(): string
{
  return running_medium_title() || 'Resume';
}

function running_page_medium_name(): string
{
  try {
    if(typeof library_item_page_medium_name === 'function')
    {
      const viewed = String(library_item_page_medium_name() || '').trim();
      if(viewed)
        return viewed;
    }
  } catch (_e) {}
  return current_running_medium_name();
}

function refresh_running_chrome(): void
{
  const title = running_section_label();
  const page_name = display_running_medium_name(running_page_medium_name());
  const section_label = page_name || title;
  const resume = resume_button_label();
  const section_title = document.getElementById('running_section_title');
  const resume_btn = document.getElementById('button_resume');
  const resume_label = document.getElementById('resume_button_label');
  if(section_title)
    section_title.textContent = section_label;
  if(resume_label)
    resume_label.textContent = resume;
  if(resume_btn)
    resume_btn.setAttribute('aria-label', resume);
}

function running_identity_key(raw: string): string
{
  return display_running_medium_name(raw).toLocaleLowerCase('en-GB');
}

function collect_record_identity_keys(record: { medium_name?: unknown, app_title?: unknown, media_names?: unknown } | null): string[]
{
  const keys: string[] = [];
  const add = (raw: unknown) => {
    const key = running_identity_key(String(raw || ''));
    if(key && keys.indexOf(key) < 0)
      keys.push(key);
  };
  if(!record)
    return keys;
  add(record.medium_name);
  if(String(record.app_title || '') !== 'c64 - start screen')
    add(record.app_title);
  const media = record.media_names;
  if(Array.isArray(media))
  {
    for(const item of media)
      add(item);
  }
  else if(media && typeof media === 'object')
  {
    const obj = media as Record<string, unknown>;
    for(const name of Object.keys(obj))
      add(obj[name]);
  }
  return keys;
}

function record_matches_running_game(record: { medium_name?: unknown, app_title?: unknown, media_names?: unknown } | null, game_key: string): boolean
{
  if(!record || !game_key)
    return false;
  return collect_record_identity_keys(record).indexOf(game_key) >= 0;
}

function instance_screenshot(record: { screenshot?: unknown, data?: unknown } | null): string
{
  if(!record)
    return '';
  let screenshot = usable_system_resume_screenshot(record.screenshot ? String(record.screenshot) : '');
  if(screenshot)
    return screenshot;
  const data = snapshot_bytes_as_u8(record.data);
  if(data)
    screenshot = usable_system_resume_screenshot(screenshot_png_from_snapshot(data));
  return screenshot;
}

async function find_last_saved_instance_for_running_game(): Promise<RunningSavedInstance | null>
{
  const page_name = running_page_medium_name();
  const game_key = running_identity_key(page_name);
  if(!game_key)
    return null;
  const viewing_other = running_identity_key(page_name) !== running_identity_key(current_running_medium_name());
  const candidates: RunningSavedInstance[] = [];
  try {
    const system = await load_system_resume() as SystemResumeRecord | null;
    const data = snapshot_bytes_as_u8(system && system.data);
    const system_keys = collect_record_identity_keys(system);
    if(system && data && (record_matches_running_game(system, game_key) || (!viewing_other && !system_keys.length)))
    {
      candidates.push({
        kind: 'system',
        id: 'system',
        created: Number(system.created || 0),
        screenshot: instance_screenshot(system),
        data: data,
        medium_name: String(system.medium_name || current_running_medium_name() || ''),
        app_title: String(system.app_title || ''),
        media_names: system.media_names || null,
        run_duration_ms: system.run_duration_ms
      });
    }
  } catch (e) {
    console.error('running system resume lookup failed', e);
  }
  try {
    if(typeof list_medium_runs === 'function')
    {
      const rows = await list_medium_runs();
      for(const row of rows)
      {
        if(!record_matches_running_game(row, game_key))
          continue;
        const data = snapshot_bytes_as_u8(row && row.data);
        if(!data)
          continue;
        candidates.push({
          kind: 'medium',
          id: row && row.id != null ? row.id : null,
          created: Number(row && row.created || 0),
          screenshot: instance_screenshot(row),
          data: data,
          medium_name: String(row && row.medium_name || ''),
          app_title: String(row && row.app_title || ''),
          media_names: row && row.media_names ? row.media_names : null,
          run_duration_ms: row && row.run_duration_ms
        });
      }
    }
  } catch (e) {
    console.error('running medium run lookup failed', e);
  }
  if(!candidates.length)
    return null;
  candidates.sort(function (a, b) {
    return Number(b.created || 0) - Number(a.created || 0);
  });
  return candidates[0];
}

function format_running_snapshot_time(created: number): string
{
  if(!created)
    return '';
  const when = new Date(created);
  if(Number.isNaN(when.getTime()))
    return '';
  const now = new Date();
  const time = when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const start_today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const start_that = new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime();
  const day_diff = Math.round((start_today - start_that) / 86400000);
  if(day_diff === 0)
    return 'Today ' + time;
  if(day_diff === 1)
    return 'Yesterday ' + time;
  return when.toLocaleDateString('en-GB') + ' ' + time;
}

function hide_running_saved_ui(): void
{
  const shot = document.getElementById('running_screenshot_group');
  const snap = document.getElementById('running_snapshot_group');
  if(shot)
    shot.setAttribute('hidden', '');
  if(snap)
    snap.setAttribute('hidden', '');
  running_saved_instance = null;
}

function show_running_saved_ui(instance: RunningSavedInstance): void
{
  running_saved_instance = instance;
  const shot_group = document.getElementById('running_screenshot_group');
  const snap_group = document.getElementById('running_snapshot_group');
  const img = document.getElementById('running_screenshot') as HTMLImageElement | null;
  const thumb = document.getElementById('running_snapshot_thumb') as HTMLImageElement | null;
  const label = document.getElementById('running_snapshot_label');
  const time = document.getElementById('running_snapshot_time');
  const screenshot = instance.screenshot || instance_screenshot(instance);
  if(img && screenshot)
    img.src = screenshot;
  if(thumb && screenshot)
    thumb.src = screenshot;
  const title = display_running_medium_name(instance.medium_name || instance.app_title) || running_section_label();
  if(label)
    label.textContent = title;
  let taken = '';
  try {
    taken = format_running_snapshot_time(instance.created);
  } catch (_e) {}
  if(time)
    time.textContent = taken;
  if(shot_group)
  {
    if(screenshot || instance.data)
      shot_group.removeAttribute('hidden');
    else
      shot_group.setAttribute('hidden', '');
  }
  if(snap_group)
  {
    if(instance.data)
      snap_group.removeAttribute('hidden');
    else
      snap_group.setAttribute('hidden', '');
  }
}

async function refresh_running_section(): Promise<void>
{
  refresh_running_chrome();
  const refresh_id = ++running_section_refresh_id;
  const instance = await find_last_saved_instance_for_running_game();
  if(refresh_id !== running_section_refresh_id)
    return;
  if(!instance)
  {
    hide_running_saved_ui();
  }
  else
  {
    show_running_saved_ui(instance);
  }
  try {
    if(typeof refresh_library_item_page === 'function')
      await refresh_library_item_page();
  } catch (e) {
    console.error(e);
  }
}

async function restore_running_saved_instance(): Promise<void>
{
  const instance = running_saved_instance || await find_last_saved_instance_for_running_game();
  if(!instance)
  {
    resume_from_paused_screenshot();
    return;
  }
  if(instance.kind === 'medium' && instance.id != null)
  {
    await restore_medium_run_from_carousel(String(instance.id));
    return;
  }
  if(machine_is_paused() && settings_panel_open())
  {
    resume_from_paused_screenshot();
    return;
  }
  const data = instance.data;
  if(!data || !snapshot_version_ok(data))
  {
    resume_from_paused_screenshot();
    return;
  }
  try {
    if(typeof running !== 'undefined' && running)
      wasm_halt();
  } catch (_e) {}
  try {
    if(typeof arm_state_media_names === 'function')
      arm_state_media_names(instance.media_names);
  } catch (_e) {}
  wasm_loadfile('running-instance.vc64', data, data.length);
  try {
    if(typeof sync_ui_after_state_load === 'function')
      sync_ui_after_state_load();
  } catch (e) {
    console.error(e);
  }
  if(instance.app_title)
  {
    try { global_apptitle = instance.app_title; } catch (_e) {}
  }
  remember_active_running_medium(instance.medium_name || instance.app_title, false);
  resume_from_paused_screenshot();
}

function bind_running_section(): void
{
  if(running_section_bound)
    return;
  running_section_bound = true;
  const activate = function (event: Event) {
    event.preventDefault();
    void restore_running_saved_instance();
  };
  const key_activate = function (event: KeyboardEvent) {
    if(event.key !== 'Enter' && event.key !== ' ')
      return;
    event.preventDefault();
    void restore_running_saved_instance();
  };
  const shot = document.getElementById('running_screenshot_hit');
  const snap = document.getElementById('running_snapshot_hit');
  if(shot)
  {
    shot.addEventListener('click', activate);
    shot.addEventListener('keydown', key_activate);
  }
  if(snap)
  {
    snap.addEventListener('click', activate);
    snap.addEventListener('keydown', key_activate);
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
  bind_running_section();
  refresh_running_chrome();
  try {
    if(typeof init_library_item_page === 'function')
      init_library_item_page();
  } catch (e) {
    console.error(e);
  }
}
