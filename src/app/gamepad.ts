// @ts-nocheck
/**
 * Web Gamepad API helpers for C64 digital joysticks.
 *
 * Pattern mirrors the Videopac host (`web/src/host/gamepad.ts`):
 *   - Left/right sticks + D-pad → 4-way digital
 *   - Face / shoulder / trigger / stick-click → primary fire
 *   - Parked unused axes (stuck at ±1) are ignored until seen near centre
 *   - Resting centre is calibrated so a biased stick releases cleanly
 *
 * Host WASM exposes a single fire line (PRESS_FIRE / RELEASE_FIRE). Extra
 * face buttons share that primary fire; there is no secondary fire channel.
 */

/** Deflection needed before a centred axis counts as a digital direction. */
const GAMEPAD_DEAD = 0.48;

/** |v| above this while never centred → unused/parked rail. */
const GAMEPAD_RAIL = 0.88;

/** Near absolute centre — proves the axis is a real stick at rest. */
const GAMEPAD_NEAR = 0.40;

/**
 * Max |rest| offset. Larger values (from warm-up while tilted) shrink the
 * opposite digital side below GAMEPAD_DEAD — e.g. rest=+0.7 makes full-down
 * only +0.3 after subtraction, so Y steers up only.
 */
const GAMEPAD_REST_MAX = 0.25;

/** Standard layout buttons that count as fire (excludes Select/Start/D-pad). */
const GAMEPAD_FIRE_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11];

/** W3C Standard Gamepad: Start — pause / settings (not fire). */
const GAMEPAD_MENU_BUTTON = 9;

/** localStorage: matched SDL remaps by gamepad_identity (indefinite). */
const GAMEPAD_SDL_CFG_KEY = 'gamepad_sdl_cfg_v1';

/** localStorage: optional cache of decompressed unique-layout DB JSON. */
const GAMEPAD_SDL_DB_CACHE_KEY = 'gamepad_sdl_db_v1';

/** App-origin mirror of compressed unique layouts (built by scripts/build-gamepad-db.mjs). */
const GAMEPAD_SDL_DB_URL = 'gamepad/sdl-layouts.json.gz';

/** SDL control names that count as primary fire (never start/back/guide/dpad). */
const GAMEPAD_SDL_FIRE_NAMES = [
    'a', 'b', 'x', 'y',
    'leftshoulder', 'rightshoulder',
    'lefttrigger', 'righttrigger',
    'leftstick', 'rightstick',
];

type GamepadAxisCal = {
    /** Samples seen after connect (for warm-up). */
    samples: number;
    /** Resting centre learned only while near absolute centre. */
    rest: number;
    /** True once this axis has proven itself near centre (real stick). */
    live: boolean;
    /** Saw |v| < NEAR — axis has been centred at least once. */
    seen_centre: boolean;
    /** Saw mid-range travel — required before right-stick rail counts. */
    seen_mid: boolean;
};

/** Per-pad axis calibration — unused axes often park at -1.0 after a false 0. */
var gamepad_axis_cal: Map<string, GamepadAxisCal[]> = new Map();

type GamepadStickState = {
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
    fire: boolean;
};

function gamepad_button_pressed(b: GamepadButton | undefined): boolean
{
    if(!b) return false;
    return !!(b.pressed || b.value > 0.5);
}

function gamepad_live_key(gp: Gamepad): string
{
    return gp.index + ':' + gp.id;
}

/**
 * Stable identity for persisting manual Port assignments across refresh.
 * Prefer full Gamepad.id (often includes vendor-product); fall back to index.
 */
function gamepad_identity(gp: Gamepad): string
{
    var id = (gp && gp.id) ? String(gp.id).trim() : '';
    if(id) return id;
    var idx = gp && typeof gp.index === 'number' ? gp.index : 0;
    return 'index:' + idx;
}

/**
 * True when Start is held — pause / settings.
 *
 * Standard path: W3C index 9, digital `.pressed` only.
 * Non-standard: only an SDL-matched `start:bN` (digital). Never axes, never
 * value>0.5, never Select, never RT/R2 — raw index 9 is often the right trigger.
 */
function gamepad_menu_button_pressed(gp: Gamepad | null | undefined): boolean
{
    if(!gp || !gp.buttons) return false;
    if(gp.mapping === 'standard')
    {
        if(gp.buttons.length <= GAMEPAD_MENU_BUTTON) return false;
        var sb = gp.buttons[GAMEPAD_MENU_BUTTON];
        return !!(sb && sb.pressed);
    }
    var remap = gamepad_remap_for(gp);
    if(!remap || typeof remap.start !== 'number') return false;
    if(gp.buttons.length <= remap.start) return false;
    var rb = gp.buttons[remap.start];
    return !!(rb && rb.pressed);
}

function gamepad_clamp_rest(rest: number): number
{
    if(rest > GAMEPAD_REST_MAX) return GAMEPAD_REST_MAX;
    if(rest < -GAMEPAD_REST_MAX) return -GAMEPAD_REST_MAX;
    return rest;
}

function gamepad_axis_slot(gp: Gamepad, i: number): GamepadAxisCal
{
    var key = gamepad_live_key(gp);
    var flags = gamepad_axis_cal.get(key);
    if(!flags)
    {
        flags = [];
        gamepad_axis_cal.set(key, flags);
    }
    var cal = flags[i];
    if(!cal)
    {
        cal = { samples: 0, rest: 0, live: false, seen_centre: false, seen_mid: false };
        flags[i] = cal;
    }
    return cal;
}

/**
 * Read one axis with Videopac-style parked-rail filtering plus rest centring.
 *
 * Browsers often report 0 on connect, then park unused axes at ±1. Warm-up
 * learns rest only near centre; axes never seen near centre stay ignored on
 * the rail. Left stick (axes 0–1) may snap straight to ±1 once centred so
 * digital / shoot-em-up sticks reach both up and down. Right stick (2–3)
 * also needs mid-range travel before rail counts — otherwise a false 0→−1
 * park permanently ORs as UP and blocks PULL_DOWN. Rest is clamped so a bad
 * centre cannot collapse one digital polarity below the dead zone.
 */
function gamepad_axis(gp: Gamepad, i: number): number
{
    if(i >= gp.axes.length) return 0;
    var v = gp.axes[i];
    if(typeof v !== 'number' || !Number.isFinite(v)) return 0;

    var cal = gamepad_axis_slot(gp, i);
    cal.samples++;
    var abs = Math.abs(v);
    var right_stick = i >= 2;

    // Warm-up: do not drive directions. Learn rest only while near centre so a
    // tilted stick cannot poison polarity (Y-only-up after rest=+0.7).
    if(cal.samples <= 10)
    {
        if(abs < GAMEPAD_NEAR)
        {
            cal.seen_centre = true;
            cal.rest = gamepad_clamp_rest(cal.rest * 0.8 + v * 0.2);
        }
        else if(abs <= GAMEPAD_RAIL)
        {
            cal.seen_mid = true;
        }
        return 0;
    }

    if(abs < GAMEPAD_NEAR)
    {
        cal.seen_centre = true;
        cal.live = true;
        cal.rest = gamepad_clamp_rest(cal.rest * 0.85 + v * 0.15);
        return v - cal.rest;
    }

    if(abs <= GAMEPAD_RAIL)
        cal.seen_mid = true;

    // Never centred → ignore until the stick returns to centre.
    if(!cal.live)
    {
        if(!cal.seen_centre)
            return 0;
        // Right stick: false connect zeros then park at −1 look like a centred
        // warm-up + rail. Demand mid-range once so that park cannot pin UP.
        if(right_stick && !cal.seen_mid && abs > GAMEPAD_RAIL)
            return 0;
        cal.live = true;
    }
    else if(right_stick && !cal.seen_mid && abs > GAMEPAD_RAIL)
    {
        // Live from warm-up centre only, then parked — drop until mid or recentre.
        return 0;
    }

    // Live stick: full rail both ways on left stick; right stick after mid proof.
    return v - cal.rest;
}

/** True when a Port 1/2 value is a Web Gamepad API index. */
function is_gamepad_port(value: any): boolean
{
    if(value == null || value === '') return false;
    return /^\d+$/.test(String(value));
}

/**
 * Short Port-menu label. Keeps `data-value` as the pad index for exclusivity;
 * only the visible text is shortened (full `id` / mapping strings break layout).
 *
 * Prefer a short product name + 1-based index (“Xbox Wireless 1”); fall back to
 * “Gamepad 1”.
 */
function gamepad_short_product(id: string): string
{
    var raw = (id || '').trim();
    if(!raw) return '';

    var base = raw;
    var paren = raw.indexOf('(');
    if(paren >= 0) base = raw.slice(0, paren).trim();

    // “045e-02fd-Xbox Wireless Controller” → product tail
    var hex = base.match(/^[0-9a-fA-F]{3,4}-[0-9a-fA-F]{3,4}-(.+)$/);
    if(hex) base = hex[1].trim();

    base = base.replace(/\s+/g, ' ').trim();
    if(!base) return '';
    if(/^standard gamepad$/i.test(base)) return '';
    if(/^xinput$/i.test(base)) return 'XInput';

    // Drop bulky “Controller” suffix only (“USB Gamepad” stays useful).
    base = base.replace(/\s+controller$/i, '').trim();
    if(!base) return '';

    if(base.length > 16)
    {
        var cut = base.slice(0, 16);
        var sp = cut.lastIndexOf(' ');
        base = (sp >= 4 ? cut.slice(0, sp) : cut).trim();
    }
    return base;
}

function gamepad_port_label(gp: Gamepad): string
{
    var n = (typeof gp.index === 'number' ? gp.index : 0) + 1;
    var product = gamepad_short_product(gp.id || '');
    if(product) return product + ' ' + n;
    return 'Gamepad ' + n;
}

function read_gamepad_stick(gp: Gamepad): GamepadStickState
{
    // Browser-standard layout wins; SDL remap only for empty / non-standard mapping.
    if(gp.mapping === 'standard')
        return read_gamepad_stick_standard(gp);

    var remap = gamepad_remap_for(gp);
    if(remap)
        return read_gamepad_stick_remapped(gp, remap);

    // No DB match yet — keep previous host heuristics (may miss Start safely).
    return read_gamepad_stick_standard(gp);
}

function read_gamepad_stick_standard(gp: Gamepad): GamepadStickState
{
    var lx = gamepad_axis(gp, 0);
    var ly = gamepad_axis(gp, 1);
    var rx = gp.axes.length > 2 ? gamepad_axis(gp, 2) : 0;
    var ry = gp.axes.length > 3 ? gamepad_axis(gp, 3) : 0;

    // Standard mapping: axis negative = left / up.
    var up = gamepad_button_pressed(gp.buttons[12]) || ly < -GAMEPAD_DEAD || ry < -GAMEPAD_DEAD;
    var down = gamepad_button_pressed(gp.buttons[13]) || ly > GAMEPAD_DEAD || ry > GAMEPAD_DEAD;
    var left = gamepad_button_pressed(gp.buttons[14]) || lx < -GAMEPAD_DEAD || rx < -GAMEPAD_DEAD;
    var right = gamepad_button_pressed(gp.buttons[15]) || lx > GAMEPAD_DEAD || rx > GAMEPAD_DEAD;

    if(up && down)
    {
        var y = Math.abs(ly) >= Math.abs(ry) ? ly : ry;
        if(y < 0) down = false;
        else up = false;
    }
    if(left && right)
    {
        var x = Math.abs(lx) >= Math.abs(rx) ? lx : rx;
        if(x < 0) right = false;
        else left = false;
    }

    var fire = false;
    for(var i = 0; i < GAMEPAD_FIRE_BUTTONS.length; i++)
    {
        if(gamepad_button_pressed(gp.buttons[GAMEPAD_FIRE_BUTTONS[i]]))
        {
            fire = true;
            break;
        }
    }

    return { up: up, down: down, left: left, right: right, fire: fire };
}

function read_gamepad_stick_remapped(gp: Gamepad, remap: GamepadSdlRemap): GamepadStickState
{
    var lx = typeof remap.leftx === 'number' ? gamepad_axis(gp, remap.leftx) : 0;
    var ly = typeof remap.lefty === 'number' ? gamepad_axis(gp, remap.lefty) : 0;
    var rx = typeof remap.rightx === 'number' ? gamepad_axis(gp, remap.rightx) : 0;
    var ry = typeof remap.righty === 'number' ? gamepad_axis(gp, remap.righty) : 0;

    var up = (typeof remap.dpup === 'number' && gamepad_button_pressed(gp.buttons[remap.dpup]))
        || ly < -GAMEPAD_DEAD || ry < -GAMEPAD_DEAD;
    var down = (typeof remap.dpdown === 'number' && gamepad_button_pressed(gp.buttons[remap.dpdown]))
        || ly > GAMEPAD_DEAD || ry > GAMEPAD_DEAD;
    var left = (typeof remap.dpleft === 'number' && gamepad_button_pressed(gp.buttons[remap.dpleft]))
        || lx < -GAMEPAD_DEAD || rx < -GAMEPAD_DEAD;
    var right = (typeof remap.dpright === 'number' && gamepad_button_pressed(gp.buttons[remap.dpright]))
        || lx > GAMEPAD_DEAD || rx > GAMEPAD_DEAD;

    if(remap.hatAxis != null && remap.hat && gp.axes && remap.hatAxis < gp.axes.length)
    {
        var hat = gamepad_hat_dirs(gp.axes[remap.hatAxis], remap.hat);
        if(hat.up) up = true;
        if(hat.down) down = true;
        if(hat.left) left = true;
        if(hat.right) right = true;
    }

    if(up && down)
    {
        var y = Math.abs(ly) >= Math.abs(ry) ? ly : ry;
        if(y < 0) down = false;
        else up = false;
    }
    if(left && right)
    {
        var x = Math.abs(lx) >= Math.abs(rx) ? lx : rx;
        if(x < 0) right = false;
        else left = false;
    }

    var fire = false;
    for(var i = 0; i < remap.fireButtons.length; i++)
    {
        if(gamepad_button_pressed(gp.buttons[remap.fireButtons[i]]))
        {
            fire = true;
            break;
        }
    }
    if(!fire)
    {
        for(var j = 0; j < remap.fireAxes.length; j++)
        {
            var ai = remap.fireAxes[j];
            if(ai < gp.axes.length && Math.abs(gp.axes[ai]) > 0.5)
            {
                fire = true;
                break;
            }
        }
    }

    return { up: up, down: down, left: left, right: right, fire: fire };
}

/** Connected pads sorted by index (may be empty until the user presses a button). */
function connected_gamepads(): Gamepad[]
{
    if(typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function')
        return [];
    var list = navigator.getGamepads();
    var out: Gamepad[] = [];
    for(var i = 0; i < list.length; i++)
    {
        var g = list[i];
        if(g && g.connected) out.push(g);
    }
    out.sort(function(a, b) { return a.index - b.index; });
    // Lazy SDL DB: only once a pad is actually present (never on pad-less machines).
    if(out.length > 0) gamepad_sdl_maybe_note(out);
    return out;
}

function forget_gamepad_axis_live(gp: Gamepad | null | undefined): void
{
    if(!gp) return;
    gamepad_axis_cal.delete(gamepad_live_key(gp));
}

function prune_gamepad_axis_live(): void
{
    var alive = new Set(connected_gamepads().map(gamepad_live_key));
    gamepad_axis_cal.forEach(function(_flags, key) {
        if(!alive.has(key)) gamepad_axis_cal.delete(key);
    });
}

/**
 * Advance axis calibration for a pad without emitting joystick commands.
 * Call every frame so warm-up does not depend on Gamepad.timestamp edges.
 */
function sample_gamepad_axes(gp: Gamepad | null | undefined): void
{
    if(!gp || !gp.connected) return;
    var n = gp.axes ? gp.axes.length : 0;
    for(var i = 0; i < n; i++) gamepad_axis(gp, i);
}

// ---------------------------------------------------------------------------
// SDL_GameControllerDB lazy remapper (host-only)
// ---------------------------------------------------------------------------

type GamepadSdlHat = { up: number; down: number; left: number; right: number };

type GamepadSdlRemap = {
    vendor: string;
    product: string;
    platform: string;
    name: string;
    /** Digital Start button index only (`start:bN`). */
    start?: number;
    fireButtons: number[];
    fireAxes: number[];
    leftx?: number;
    lefty?: number;
    rightx?: number;
    righty?: number;
    dpup?: number;
    dpdown?: number;
    dpleft?: number;
    dpright?: number;
    hatAxis?: number;
    hat?: GamepadSdlHat;
};

type GamepadSdlDb = {
    v: number;
    layouts: string[];
    ids: Record<string, number>;
    guids: Record<string, number>;
};

var gamepad_sdl_db: GamepadSdlDb | null = null;
var gamepad_sdl_db_promise: Promise<GamepadSdlDb | null> | null = null;
var gamepad_sdl_fetch_started = false;
/** identity → remap (memory); also mirrored in localStorage GAMEPAD_SDL_CFG_KEY. */
var gamepad_sdl_cfg_mem: Record<string, GamepadSdlRemap> = Object.create(null);
var gamepad_sdl_cfg_loaded = false;
/** identity → true once we tried DB match this session (avoid repeat scans). */
var gamepad_sdl_tried: Record<string, boolean> = Object.create(null);

function gamepad_sdl_platform(): string
{
    if(typeof navigator === 'undefined') return '';
    var nav: any = navigator;
    var platform = (nav.userAgentData && nav.userAgentData.platform) || nav.platform || '';
    var ua = nav.userAgent || '';
    if(['Macintosh', 'MacIntel', 'MacPPC', 'Mac68K', 'macOS'].indexOf(platform) !== -1)
        return 'Mac OS X';
    if(['iPhone', 'iPad', 'iPod'].indexOf(platform) !== -1) return 'iOS';
    if(['Win32', 'Win64', 'Windows', 'WinCE'].indexOf(platform) !== -1) return 'Windows';
    if(/Android/.test(ua)) return 'Android';
    if(/Linux/.test(platform)) return 'Linux';
    return '';
}

function gamepad_parse_vendor_product(id: string): { vendor: string; product: string; name: string }
{
    var input = id || '';
    var ff = input.match(/^([0-9a-fA-F]{1,4})-([0-9a-fA-F]{1,4})-(.*)$/);
    if(ff)
    {
        return {
            vendor: ff[1].toLowerCase().padStart(4, '0'),
            product: ff[2].toLowerCase().padStart(4, '0'),
            name: (ff[3] || '').trim(),
        };
    }
    var name_m = input.match(/^(.*?) \(/);
    var vendor_m = input.match(/Vendor:\s*([0-9a-fA-F]+)/i);
    var product_m = input.match(/Product:\s*([0-9a-fA-F]+)/i);
    return {
        name: name_m ? name_m[1].trim() : '',
        vendor: vendor_m ? vendor_m[1].toLowerCase().padStart(4, '0') : '',
        product: product_m ? product_m[1].toLowerCase().padStart(4, '0') : '',
    };
}

function gamepad_load_sdl_cfg_store(): Record<string, GamepadSdlRemap>
{
    if(gamepad_sdl_cfg_loaded) return gamepad_sdl_cfg_mem;
    gamepad_sdl_cfg_loaded = true;
    try
    {
        var raw = localStorage.getItem(GAMEPAD_SDL_CFG_KEY);
        if(raw)
        {
            var parsed = JSON.parse(raw);
            if(parsed && typeof parsed === 'object')
                gamepad_sdl_cfg_mem = parsed;
        }
    }
    catch(_e) { /* private mode / quota */ }
    return gamepad_sdl_cfg_mem;
}

function gamepad_save_sdl_cfg_store(): void
{
    try
    {
        localStorage.setItem(GAMEPAD_SDL_CFG_KEY, JSON.stringify(gamepad_sdl_cfg_mem));
    }
    catch(_e) { /* quota */ }
}

function gamepad_persist_sdl_remap(identity: string, remap: GamepadSdlRemap): void
{
    gamepad_load_sdl_cfg_store();
    gamepad_sdl_cfg_mem[identity] = remap;
    gamepad_save_sdl_cfg_store();
}

/**
 * Parse one SDL binding layout string into a host remap.
 * Start is accepted only as `start:bN` (never axes / triggers).
 */
function gamepad_parse_sdl_layout(
    layout: string,
    meta: { vendor: string; product: string; platform: string; name: string }
): GamepadSdlRemap
{
    var remap: GamepadSdlRemap = {
        vendor: meta.vendor,
        product: meta.product,
        platform: meta.platform,
        name: meta.name || '',
        fireButtons: [],
        fireAxes: [],
    };
    var hat: GamepadSdlHat = { up: 0, down: 0, left: 0, right: 0 };
    var hat_axis: number | undefined;
    var hat_any = false;
    var parts = layout.split(',');
    for(var i = 0; i < parts.length; i++)
    {
        var part = parts[i];
        if(!part) continue;
        var colon = part.indexOf(':');
        if(colon < 0) continue;
        var key = part.slice(0, colon);
        var val = part.slice(colon + 1);
        var m = val.match(/^([+\-]?)([abh])([\d.]+)(~)?$/);
        if(!m) continue;
        var sign = m[1];
        var kind = m[2];
        var num_raw = m[3];

        if(kind === 'b')
        {
            var bi = parseInt(num_raw, 10);
            if(!Number.isFinite(bi)) continue;
            if(key === 'start')
                remap.start = bi;
            else if(GAMEPAD_SDL_FIRE_NAMES.indexOf(key) !== -1)
                remap.fireButtons.push(bi);
            else if(key === 'dpup') remap.dpup = bi;
            else if(key === 'dpdown') remap.dpdown = bi;
            else if(key === 'dpleft') remap.dpleft = bi;
            else if(key === 'dpright') remap.dpright = bi;
        }
        else if(kind === 'a')
        {
            var ai = parseInt(num_raw, 10);
            if(!Number.isFinite(ai)) continue;
            if(key === 'leftx') remap.leftx = ai;
            else if(key === 'lefty') remap.lefty = ai;
            else if(key === 'rightx') remap.rightx = ai;
            else if(key === 'righty') remap.righty = ai;
            else if(key === 'lefttrigger' || key === 'righttrigger')
                remap.fireAxes.push(ai);
            // start:aN intentionally ignored — never treat axes as Start.
            void sign;
        }
        else if(kind === 'h')
        {
            var hat_parts = num_raw.split('.');
            var axis_i = parseInt(hat_parts[0], 10);
            var mask = parseInt(hat_parts[1] || '0', 10);
            if(!Number.isFinite(axis_i) || !Number.isFinite(mask)) continue;
            hat_axis = axis_i;
            if(key === 'dpup') { hat.up = mask; hat_any = true; }
            else if(key === 'dpdown') { hat.down = mask; hat_any = true; }
            else if(key === 'dpleft') { hat.left = mask; hat_any = true; }
            else if(key === 'dpright') { hat.right = mask; hat_any = true; }
        }
    }
    if(hat_any && hat_axis != null)
    {
        remap.hatAxis = hat_axis;
        remap.hat = hat;
    }
    return remap;
}

/** SDL hat on a browser axis: value ≈ n/7 for n in 0..7. */
function gamepad_hat_dirs(
    axis_value: number,
    hat: GamepadSdlHat
): { up: boolean; down: boolean; left: boolean; right: boolean }
{
    var out = { up: false, down: false, left: false, right: false };
    if(typeof axis_value !== 'number' || !Number.isFinite(axis_value)) return out;
    var n = Math.round(axis_value * 7);
    if(Math.abs(axis_value * 7 - n) > 0.0001) return out;
    // SDL hat bitmasks: 1 up, 2 right, 4 down, 8 left (and diagonals OR'd).
    var bits = 0;
    if(n === 0) bits = 1;
    else if(n === 1) bits = 1 | 2;
    else if(n === 2) bits = 2;
    else if(n === 3) bits = 2 | 4;
    else if(n === 4) bits = 4;
    else if(n === 5) bits = 4 | 8;
    else if(n === 6) bits = 8;
    else if(n === 7) bits = 8 | 1;
    else return out;
    out.up = !!(bits & hat.up);
    out.down = !!(bits & hat.down);
    out.left = !!(bits & hat.left);
    out.right = !!(bits & hat.right);
    return out;
}

async function gamepad_sdl_decompress_gzip(buf: ArrayBuffer): Promise<string>
{
    if(typeof DecompressionStream === 'function')
    {
        var ds = new DecompressionStream('gzip');
        var stream = new Response(buf).body!.pipeThrough(ds);
        return await new Response(stream).text();
    }
    throw new Error('DecompressionStream unavailable');
}

async function gamepad_sdl_load_db(): Promise<GamepadSdlDb | null>
{
    if(gamepad_sdl_db) return gamepad_sdl_db;
    try
    {
        var cached = localStorage.getItem(GAMEPAD_SDL_DB_CACHE_KEY);
        if(cached)
        {
            var from_cache = JSON.parse(cached);
            if(from_cache && from_cache.v === 1 && Array.isArray(from_cache.layouts))
            {
                gamepad_sdl_db = from_cache;
                return gamepad_sdl_db;
            }
        }
    }
    catch(_e) { /* ignore */ }

    var res = await fetch(GAMEPAD_SDL_DB_URL, { credentials: 'same-origin' });
    if(!res.ok) throw new Error('SDL DB fetch ' + res.status);
    var buf = await res.arrayBuffer();
    var text = await gamepad_sdl_decompress_gzip(buf);
    var parsed = JSON.parse(text);
    if(!parsed || parsed.v !== 1 || !Array.isArray(parsed.layouts))
        throw new Error('SDL DB shape');
    gamepad_sdl_db = parsed;
    try
    {
        localStorage.setItem(GAMEPAD_SDL_DB_CACHE_KEY, text);
    }
    catch(_e) { /* quota — matched configs still persist */ }
    return gamepad_sdl_db;
}

/**
 * Start a single lazy fetch of the compressed unique-layout DB.
 * Call only when a pad is present (gamepadconnected / getGamepads with a pad).
 */
function gamepad_sdl_ensure_db(): Promise<GamepadSdlDb | null>
{
    if(gamepad_sdl_db) return Promise.resolve(gamepad_sdl_db);
    if(gamepad_sdl_db_promise) return gamepad_sdl_db_promise;
    gamepad_sdl_fetch_started = true;
    gamepad_sdl_db_promise = gamepad_sdl_load_db()
        .then(function(db) { return db; })
        .catch(function(err) {
            console.warn('PWA64: SDL gamepad DB load failed', err);
            gamepad_sdl_db_promise = null;
            return null;
        });
    return gamepad_sdl_db_promise;
}

/**
 * Cheap per-poll gate: start fetch on first pad sighting; after DB is ready,
 * match any new non-standard pads that lack a persisted config.
 */
function gamepad_sdl_maybe_note(pads: Gamepad[]): void
{
    if(!pads || pads.length === 0) return;
    if(!gamepad_sdl_fetch_started)
    {
        gamepad_sdl_note_present(pads[0]);
        return;
    }
    if(!gamepad_sdl_db) return;
    gamepad_load_sdl_cfg_store();
    for(var i = 0; i < pads.length; i++)
    {
        var gp = pads[i];
        if(!gp || gp.mapping === 'standard') continue;
        var id = gamepad_identity(gp);
        if(gamepad_sdl_cfg_mem[id] || gamepad_sdl_tried[id]) continue;
        gamepad_sdl_match_pad(gp, gamepad_sdl_db);
    }
}

/** Trigger lazy DB load + match for a connected pad (or any present pad). */
function gamepad_sdl_note_present(gp?: Gamepad | null): void
{
    gamepad_sdl_ensure_db().then(function(db) {
        if(!db) return;
        var pads = connected_gamepads_raw();
        if(gp && gp.connected)
        {
            var found = false;
            for(var j = 0; j < pads.length; j++)
            {
                if(pads[j].index === gp.index) { found = true; break; }
            }
            if(!found) pads.push(gp);
        }
        for(var i = 0; i < pads.length; i++)
            gamepad_sdl_match_pad(pads[i], db);
    });
}

/** Like connected_gamepads but without re-entering the lazy fetch note. */
function connected_gamepads_raw(): Gamepad[]
{
    if(typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function')
        return [];
    var list = navigator.getGamepads();
    var out: Gamepad[] = [];
    for(var i = 0; i < list.length; i++)
    {
        var g = list[i];
        if(g && g.connected) out.push(g);
    }
    out.sort(function(a, b) { return a.index - b.index; });
    return out;
}

function gamepad_sdl_match_pad(gp: Gamepad, db: GamepadSdlDb): GamepadSdlRemap | null
{
    if(!gp) return null;
    // Browser remapped pads keep the standard path — no DB needed for Start.
    if(gp.mapping === 'standard') return null;

    var identity = gamepad_identity(gp);
    gamepad_load_sdl_cfg_store();
    if(gamepad_sdl_cfg_mem[identity]) return gamepad_sdl_cfg_mem[identity];
    if(gamepad_sdl_tried[identity]) return null;
    gamepad_sdl_tried[identity] = true;

    var ids = gamepad_parse_vendor_product(gp.id || '');
    if(!ids.vendor || !ids.product) return null;
    var platform = gamepad_sdl_platform();
    var layout_i = -1;
    if(platform)
    {
        var key = platform + '|' + ids.vendor + '|' + ids.product;
        if(typeof db.ids[key] === 'number') layout_i = db.ids[key];
    }
    // Fallback: any platform with same vid/pid (prefer first listed).
    if(layout_i < 0)
    {
        var suffix = '|' + ids.vendor + '|' + ids.product;
        var keys = Object.keys(db.ids);
        for(var k = 0; k < keys.length; k++)
        {
            if(keys[k].endsWith(suffix))
            {
                layout_i = db.ids[keys[k]];
                break;
            }
        }
    }
    if(layout_i < 0 || layout_i >= db.layouts.length) return null;
    var remap = gamepad_parse_sdl_layout(db.layouts[layout_i], {
        vendor: ids.vendor,
        product: ids.product,
        platform: platform || '',
        name: ids.name || gp.id || '',
    });
    gamepad_persist_sdl_remap(identity, remap);
    return remap;
}

/**
 * Synchronous remap lookup for polling. Uses persisted / in-memory match only;
 * kicks a lazy DB load when missing so the next frames can pick it up.
 */
function gamepad_remap_for(gp: Gamepad | null | undefined): GamepadSdlRemap | null
{
    if(!gp || gp.mapping === 'standard') return null;
    var identity = gamepad_identity(gp);
    gamepad_load_sdl_cfg_store();
    var hit = gamepad_sdl_cfg_mem[identity];
    if(hit) return hit;
    if(gamepad_sdl_db)
        return gamepad_sdl_match_pad(gp, gamepad_sdl_db);
    gamepad_sdl_note_present(gp);
    return null;
}
