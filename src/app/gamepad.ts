// @ts-nocheck
/**
 * Web Gamepad API helpers for C64 digital joysticks.
 *
 * Pattern mirrors the Videopac host (`web/src/host/gamepad.ts`):
 *   - Left stick + D-pad → 4-way digital (SDL remap never uses right stick /
 *     trigger axes for movement — RT must not steer)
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

/** W3C Standard Gamepad: Back / Select — also toggles pause / settings. */
const GAMEPAD_MENU_BACK_BUTTON = 8;

/** localStorage: matched SDL remaps by gamepad_identity (indefinite). */
const GAMEPAD_SDL_CFG_KEY = 'gamepad_sdl_cfg_v6';

/** Prior cfg keys — cleared on load so bad stick/RT / Linux-Xbox remaps cannot stick. */
const GAMEPAD_SDL_CFG_LEGACY_KEYS = [
    'gamepad_sdl_cfg_v1',
    'gamepad_sdl_cfg_v2',
    'gamepad_sdl_cfg_v3',
    'gamepad_sdl_cfg_v4',
    'gamepad_sdl_cfg_v5',
];

/** localStorage: optional cache of decompressed unique-layout DB JSON. */
const GAMEPAD_SDL_DB_CACHE_KEY = 'gamepad_sdl_db_v1';

/**
 * When Mac/Windows lacks an SDL row for these 8BitDo Ultimate 2 family
 * product IDs (Xbox/BT modes often only exist as Linux), try these aliases
 * so we do not pick Linux start:b7 while Chrome HID uses start:b11.
 */
const GAMEPAD_SDL_PRODUCT_ALIASES: Record<string, string[]> = {
    // Ultimate 2 / 2C Xbox-mode + BT product ids → DInput-style Ultimate rows
    '3106': ['6012', '301b', '301d', '310a', '3012'],
    '3107': ['6012', '301b', '301d', '310a', '3012'],
    '310a': ['6012', '301b', '301d', '3012'],
    '310b': ['6012', '301b', '301d', '310a', '3012'],
    '6012': ['301b', '301d', '310a', '3012'],
    // Ultimate 2.4G D-input (receiver / cable) — keep family aliases for GUID misses
    '3012': ['3013', '3016', '301b', '301d', '6012'],
    '3013': ['3012', '3016', '301b', '301d', '6012'],
    '3016': ['3012', '3013', '301b', '301d', '6012'],
};

/**
 * Ultimate 2 / 2.4G / C family. Mac SDL rows bind RT as `righttrigger:aN` and
 * right stick as a2/a3 — Chrome HID often parks LT/RT on a2/a3. Prefer Windows
 * DInput (button triggers) so RT never shares an axis with stick rails.
 */
const GAMEPAD_SDL_PREFER_BUTTON_TRIGGERS: Record<string, boolean> = {
    '3106': true,
    '3107': true,
    '310a': true,
    '310b': true,
    '3012': true, // Ultimate 2.4G
    '3013': true,
    '3016': true, // Ultimate C 2.4G
    '301b': true,
    '301d': true,
    '6012': true,
};

/**
 * 8BitDo products whose Mac/Windows HID order keeps Select/Start at raw
 * b10/b11 (SDL `back:b10` / `start:b11`). Used when the browser claims
 * `mapping: "standard"` without remapping those buttons (Apple GC), or when
 * the SDL DB has not matched yet.
 */
const GAMEPAD_8BITDO_RAW_MENU_PRODUCTS: Record<string, boolean> = {
    '3012': true, // Ultimate 2.4G D-input (cable / receiver after mode switch)
    '3013': true, // Ultimate 2.4G receiver config / sibling
    '3016': true, // Ultimate C 2.4G
    '301b': true,
    '301d': true,
    '3100': true,
    '3101': true,
    '3102': true,
    '3103': true,
    '3104': true,
    '3105': true,
    '3106': true,
    '3107': true,
    '310a': true,
    '310b': true,
    '6012': true,
};

/**
 * Chromium macOS applies Mapper8BitDoBluetooth for these PIDs — Select/Start
 * become standard 8/9. Do not treat raw 10/11 as menu on that path (those are L3/R3).
 */
const GAMEPAD_CHROMIUM_MAC_STANDARD_MENU: Record<string, boolean> = {
    '301b': true,
    '6012': true,
};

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

/** Digital press at a raw button index (never value>0.5 — avoids RT-as-menu). */
function gamepad_digital_button_pressed(gp: Gamepad, index: number): boolean
{
    return gp.buttons.length > index
        && !!(gp.buttons[index] && gp.buttons[index].pressed);
}

/**
 * Ultimate-family pads whose HID Select/Start are raw b10/b11. Skips Chromium
 * Mac’s remapped 301b/6012 when mapping is already standard (those use 8/9;
 * 10/11 are stick clicks there).
 */
function gamepad_8bitdo_raw_menu_eligible(gp: Gamepad): boolean
{
    var ids = gamepad_parse_vendor_product(gp.id || '');
    if(ids.vendor !== '2dc8') return false;
    if(!GAMEPAD_8BITDO_RAW_MENU_PRODUCTS[ids.product]) return false;
    if(gp.mapping === 'standard'
        && GAMEPAD_CHROMIUM_MAC_STANDARD_MENU[ids.product]
        && gamepad_sdl_platform() === 'Mac OS X')
        return false;
    return true;
}

/** Raw b10 (Back) / b11 (Start) — Ultimate 2.4G D-input HID order. */
function gamepad_8bitdo_raw_menu_pressed(gp: Gamepad): boolean
{
    return gamepad_digital_button_pressed(gp, 10)
        || gamepad_digital_button_pressed(gp, 11);
}

/**
 * Settings confirm — SDL `a`, else W3C standard button 0.
 * Same routing as sticks: true `standard` mapping uses 0; pads that only claim
 * standard (8BitDo raw menu) follow the SDL remap when matched.
 */
function gamepad_confirm_pressed(gp: Gamepad | null | undefined): boolean
{
    if(!gp || !gp.buttons) return false;
    if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp))
        return gamepad_digital_button_pressed(gp, 0);
    var remap = gamepad_remap_for(gp);
    if(remap && typeof remap.a === 'number')
        return gamepad_digital_button_pressed(gp, remap.a);
    return gamepad_digital_button_pressed(gp, 0);
}

/**
 * Settings cancel / Escape — SDL `b`, else W3C standard button 1.
 */
function gamepad_cancel_pressed(gp: Gamepad | null | undefined): boolean
{
    if(!gp || !gp.buttons) return false;
    if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp))
        return gamepad_digital_button_pressed(gp, 1);
    var remap = gamepad_remap_for(gp);
    if(remap && typeof remap.b === 'number')
        return gamepad_digital_button_pressed(gp, remap.b);
    return gamepad_digital_button_pressed(gp, 1);
}

/**
 * True when Start or Back is held — pause / settings navbar toggle.
 *
 * Standard path: W3C Start (9) OR Back/Select (8), digital `.pressed` only.
 * Non-standard: SDL-matched `start:bN` OR `back:bN` (digital). Never axes,
 * never value>0.5, never RT/R2 — raw index 9 is often the right trigger.
 *
 * Ultimate 2.4G (`2dc8:3012` etc.): some hosts claim `mapping: "standard"`
 * while Select/Start stay at raw b10/b11 (tester lights B10/B11). Also cover
 * the window before an SDL row is matched.
 */
function gamepad_menu_button_pressed(gp: Gamepad | null | undefined): boolean
{
    if(!gp || !gp.buttons) return false;
    if(gp.mapping === 'standard')
    {
        var start_ok = gamepad_digital_button_pressed(gp, GAMEPAD_MENU_BUTTON);
        var back_ok = gamepad_digital_button_pressed(gp, GAMEPAD_MENU_BACK_BUTTON);
        if(start_ok || back_ok) return true;
        // Fake / Apple-GC “standard”: Ultimate Select/Start still at b10/b11.
        if(gamepad_8bitdo_raw_menu_eligible(gp) && gamepad_8bitdo_raw_menu_pressed(gp))
            return true;
        return false;
    }
    var remap = gamepad_remap_for(gp);
    if(remap)
    {
        if(typeof remap.start === 'number'
            && gamepad_digital_button_pressed(gp, remap.start))
            return true;
        if(typeof remap.back === 'number'
            && gamepad_digital_button_pressed(gp, remap.back))
            return true;
        return false;
    }
    // SDL DB still loading / no row — Ultimate D-input menu is b10/b11.
    if(gamepad_8bitdo_raw_menu_eligible(gp) && gamepad_8bitdo_raw_menu_pressed(gp))
        return true;
    return false;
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
    // True browser remap wins. Ultimate pads that only *claim* standard still
    // need SDL (hat d-pad, Start at b11) — see gamepad_8bitdo_raw_menu_eligible.
    if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp))
        return read_gamepad_stick_standard(gp);

    var remap = gamepad_remap_for(gp);
    if(remap)
        return read_gamepad_stick_remapped(gp, remap);

    // No DB match yet — keep previous host heuristics (may miss Start safely).
    return read_gamepad_stick_standard(gp);
}

function read_gamepad_stick_standard(gp: Gamepad): GamepadStickState
{
    // Movement: left stick (0/1) + D-pad ONLY. Never axes 2+ — on Ultimate 2.4G
    // Chrome HID those are often LT/RT (rest −1). Touching RT marks the rail
    // live, then park at −1 locks permanent PULL_UP in emu + settings nav.
    var lx = gamepad_axis(gp, 0);
    var ly = gamepad_axis(gp, 1);

    // Standard mapping: axis negative = left / up.
    var up = gamepad_button_pressed(gp.buttons[12]) || ly < -GAMEPAD_DEAD;
    var down = gamepad_button_pressed(gp.buttons[13]) || ly > GAMEPAD_DEAD;
    var left = gamepad_button_pressed(gp.buttons[14]) || lx < -GAMEPAD_DEAD;
    var right = gamepad_button_pressed(gp.buttons[15]) || lx > GAMEPAD_DEAD;

    if(up && down)
    {
        if(ly < 0) down = false;
        else up = false;
    }
    if(left && right)
    {
        if(lx < 0) right = false;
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
    // Movement: left stick + d-pad / hat ONLY. Never rightx/righty — on many
    // Ultimate 2 Xbox-mode HID orders those SDL axes are actually LT/RT.
    var lx = typeof remap.leftx === 'number' ? gamepad_axis(gp, remap.leftx) : 0;
    var ly = typeof remap.lefty === 'number' ? gamepad_axis(gp, remap.lefty) : 0;

    var up = (typeof remap.dpup === 'number' && gamepad_button_pressed(gp.buttons[remap.dpup]))
        || ly < -GAMEPAD_DEAD;
    var down = (typeof remap.dpdown === 'number' && gamepad_button_pressed(gp.buttons[remap.dpdown]))
        || ly > GAMEPAD_DEAD;
    var left = (typeof remap.dpleft === 'number' && gamepad_button_pressed(gp.buttons[remap.dpleft]))
        || lx < -GAMEPAD_DEAD;
    var right = (typeof remap.dpright === 'number' && gamepad_button_pressed(gp.buttons[remap.dpright]))
        || lx > GAMEPAD_DEAD;

    // Hat must not be an LT/RT axis — mixed SDL rows would steer from triggers.
    if(remap.hatAxis != null && remap.hat && gp.axes && remap.hatAxis < gp.axes.length
        && remap.fireAxes.indexOf(remap.hatAxis) === -1
        && remap.hatAxis !== remap.leftx && remap.hatAxis !== remap.lefty)
    {
        var hat = gamepad_hat_dirs(gp.axes[remap.hatAxis], remap.hat);
        if(hat.up) up = true;
        if(hat.down) down = true;
        if(hat.left) left = true;
        if(hat.right) right = true;
    }

    if(up && down)
    {
        if(ly < 0) down = false;
        else up = false;
    }
    if(left && right)
    {
        if(lx < 0) right = false;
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
            // Triggers rest at -1 or 0; only the positive half is a pull.
            // Never use Math.abs — resting −1 would look like continuous fire.
            if(ai < gp.axes.length && gp.axes[ai] > 0.5)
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
 * Only left-stick axes (or SDL leftx/lefty) — never warm LT/RT rails that park
 * at −1 after a touch (that residue previously locked PULL_UP).
 */
function sample_gamepad_axes(gp: Gamepad | null | undefined): void
{
    if(!gp || !gp.connected) return;
    var remap = gamepad_remap_for(gp);
    if(remap)
    {
        if(typeof remap.leftx === 'number') gamepad_axis(gp, remap.leftx);
        if(typeof remap.lefty === 'number') gamepad_axis(gp, remap.lefty);
        return;
    }
    if(gp.axes && gp.axes.length > 0) gamepad_axis(gp, 0);
    if(gp.axes && gp.axes.length > 1) gamepad_axis(gp, 1);
}

/**
 * Drop per-axis cal for non-stick rails (LT/RT / right stick). Call after a
 * remap match or when clearing stuck directions so a prior RT touch cannot
 * leave axis 2/3 “live” at −1 if anything re-reads them.
 */
function reset_gamepad_non_stick_axis_cal(gp: Gamepad | null | undefined): void
{
    if(!gp) return;
    var key = gamepad_live_key(gp);
    var flags = gamepad_axis_cal.get(key);
    if(!flags) return;
    var keep = new Set<number>();
    var remap = gamepad_remap_for(gp);
    if(remap)
    {
        if(typeof remap.leftx === 'number') keep.add(remap.leftx);
        if(typeof remap.lefty === 'number') keep.add(remap.lefty);
    }
    else
    {
        keep.add(0);
        keep.add(1);
    }
    for(var i = 0; i < flags.length; i++)
    {
        if(!keep.has(i)) delete flags[i];
    }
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
    /** Digital Start button index (`start:bN`). */
    start?: number;
    /** Digital Back/Select button index (`back:bN`) — also toggles navbar. */
    back?: number;
    /** SDL face `a` — settings confirm (standard mapping button 0). */
    a?: number;
    /** SDL face `b` — settings cancel / Escape (standard mapping button 1). */
    b?: number;
    fireButtons: number[];
    /** Axis indices for LT/RT only (`lefttrigger:aN` / `righttrigger:aN`). */
    fireAxes: number[];
    /** Left stick X — only stick axes used for movement. */
    leftx?: number;
    /** Left stick Y — only stick axes used for movement. */
    lefty?: number;
    /** Parsed but unused for movement (right stick must never drive the C64 stick). */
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
    // Firefox-style "Name - vendor:product-…" / trailing "xxxx:yyyy"
    var colon = input.match(/(?:^|[^\w])([0-9a-fA-F]{4}):([0-9a-fA-F]{4})(?:[^\w]|$)/);
    if(colon)
    {
        return {
            vendor: colon[1].toLowerCase(),
            product: colon[2].toLowerCase(),
            name: (input.match(/^(.*?)(?:\s+-\s+|\s*\(|$)/) || ['', ''])[1].trim(),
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

/**
 * Platform preference when an exact platform|vid|pid row is missing.
 * Ultimate 2 / 2.4G on Mac: prefer Windows DInput (button triggers, start:b11)
 * over Mac rows that put LT/RT on a2/a3 next to leftx/lefty.
 */
function gamepad_sdl_platform_fallback_order(platform: string, product?: string): string[]
{
    var prefer_btn_triggers = !!(product && GAMEPAD_SDL_PREFER_BUTTON_TRIGGERS[product]);
    if(platform === 'Mac OS X')
    {
        if(prefer_btn_triggers)
            return ['Windows', 'Mac OS X', 'Linux', 'Android', 'iOS'];
        return ['Mac OS X', 'Windows', 'Linux', 'Android', 'iOS'];
    }
    if(platform === 'Windows')
        return ['Windows', 'Mac OS X', 'Linux', 'Android', 'iOS'];
    if(platform === 'Linux')
        return ['Linux', 'Windows', 'Mac OS X', 'Android', 'iOS'];
    if(platform === 'Android')
        return ['Android', 'Linux', 'Windows', 'Mac OS X', 'iOS'];
    if(platform === 'iOS')
        return ['iOS', 'Mac OS X', 'Windows', 'Linux', 'Android'];
    return ['Windows', 'Mac OS X', 'Linux', 'Android', 'iOS'];
}

/**
 * True when a layout looks like Linux Xbox HID (start:b7 / shoulder:b4) — often
 * wrong for Chrome on Mac/Windows, where Ultimate-family Start is b11.
 */
function gamepad_sdl_layout_is_linux_xbox(layout: string): boolean
{
    if(!layout) return false;
    return /(?:^|,)start:b7(?:$|,)/.test(layout)
        && /(?:^|,)leftshoulder:b4(?:$|,)/.test(layout);
}

/** Extract vendor/product from a 32-char SDL GUID (little-endian USB fields). */
function gamepad_sdl_guid_vendor_product(guid: string): { vendor: string; product: string } | null
{
    if(!guid || guid.length !== 32 || !/^[0-9a-fA-F]{32}$/.test(guid)) return null;
    var g = guid.toLowerCase();
    return {
        vendor: g.slice(10, 12) + g.slice(8, 10),
        product: g.slice(18, 20) + g.slice(16, 18),
    };
}

/** Drop remaps that map trigger axes as left stick or lack any movement source. */
function gamepad_sdl_remap_is_sane(remap: GamepadSdlRemap | null | undefined): boolean
{
    if(!remap || typeof remap !== 'object') return false;
    if(typeof remap.start !== 'number' && typeof remap.back !== 'number')
        return false;
    // Linux Xbox HID (start:b7) is wrong for Chrome Mac/Windows Ultimate HID (b11).
    if(remap.vendor === '2dc8'
        && typeof remap.start === 'number' && remap.start === 7
        && gamepad_sdl_platform() !== 'Linux')
        return false;
    var fire_axes = Array.isArray(remap.fireAxes) ? remap.fireAxes : [];
    if(typeof remap.leftx === 'number' && fire_axes.indexOf(remap.leftx) !== -1)
        return false;
    if(typeof remap.lefty === 'number' && fire_axes.indexOf(remap.lefty) !== -1)
        return false;
    var has_stick = typeof remap.leftx === 'number' && typeof remap.lefty === 'number';
    var has_dpad = typeof remap.dpup === 'number' || typeof remap.dpdown === 'number'
        || typeof remap.dpleft === 'number' || typeof remap.dpright === 'number';
    var has_hat = remap.hatAxis != null && !!remap.hat;
    if(!has_stick && !has_dpad && !has_hat) return false;
    return true;
}

function gamepad_load_sdl_cfg_store(): Record<string, GamepadSdlRemap>
{
    if(gamepad_sdl_cfg_loaded) return gamepad_sdl_cfg_mem;
    gamepad_sdl_cfg_loaded = true;
    try
    {
        // Drop legacy v1/v2 caches that may have right-stick/RT confusion baked in.
        for(var li = 0; li < GAMEPAD_SDL_CFG_LEGACY_KEYS.length; li++)
        {
            try { localStorage.removeItem(GAMEPAD_SDL_CFG_LEGACY_KEYS[li]); }
            catch(_e0) { /* private mode */ }
        }
        var raw = localStorage.getItem(GAMEPAD_SDL_CFG_KEY);
        if(raw)
        {
            var parsed = JSON.parse(raw);
            if(parsed && typeof parsed === 'object')
            {
                var cleaned: Record<string, GamepadSdlRemap> = Object.create(null);
                var keys = Object.keys(parsed);
                var changed = false;
                for(var ki = 0; ki < keys.length; ki++)
                {
                    var id = keys[ki];
                    var entry = parsed[id];
                    if(gamepad_sdl_remap_is_sane(entry))
                        cleaned[id] = entry;
                    else
                        changed = true;
                }
                gamepad_sdl_cfg_mem = cleaned;
                if(changed) gamepad_save_sdl_cfg_store();
            }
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
 * Start/Back accepted only as `start:bN` / `back:bN` (never axes / triggers).
 * Stick movement uses leftx/lefty only; righttrigger/lefttrigger never become stick.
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
    var trigger_axes: number[] = [];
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
            else if(key === 'back')
                remap.back = bi;
            else if(key === 'a')
            {
                remap.a = bi;
                remap.fireButtons.push(bi);
            }
            else if(key === 'b')
            {
                remap.b = bi;
                remap.fireButtons.push(bi);
            }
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
                trigger_axes.push(ai);
            // start/back:aN intentionally ignored — never treat axes as menu.
            // Never bind trigger keys onto leftx/lefty/rightx/righty.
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
    // If SDL (or a bad merge) assigned the same axis as stick and trigger, keep
    // it as fire only — never drive the C64 stick from LT/RT.
    for(var ti = 0; ti < trigger_axes.length; ti++)
    {
        var tax = trigger_axes[ti];
        if(remap.leftx === tax) delete remap.leftx;
        if(remap.lefty === tax) delete remap.lefty;
        if(remap.rightx === tax) delete remap.rightx;
        if(remap.righty === tax) delete remap.righty;
        if(remap.hatAxis === tax)
        {
            delete remap.hatAxis;
            delete remap.hat;
        }
        if(remap.fireAxes.indexOf(tax) === -1) remap.fireAxes.push(tax);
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
        if(!gp) continue;
        if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp)) continue;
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

/**
 * Resolve a layout index for vendor/product with platform preference, product
 * aliases (Ultimate 2 family), and GUID reverse-lookup when ids miss.
 */
function gamepad_sdl_resolve_layout(
    db: GamepadSdlDb,
    vendor: string,
    product: string,
    platform: string
): { layout_i: number; matched_platform: string; matched_product: string }
{
    var empty = { layout_i: -1, matched_platform: '', matched_product: '' };
    if(!vendor || !product) return empty;

    var products = [product];
    var aliases = GAMEPAD_SDL_PRODUCT_ALIASES[product];
    if(aliases)
    {
        for(var a = 0; a < aliases.length; a++)
        {
            if(products.indexOf(aliases[a]) === -1) products.push(aliases[a]);
        }
    }

    var platforms = gamepad_sdl_platform_fallback_order(platform || '', product);
    var best = empty;
    var best_score = -1;

    function consider(plat: string, prod: string, layout_i: number, via_alias: boolean, via_guid: boolean)
    {
        if(layout_i < 0 || layout_i >= db.layouts.length) return;
        var layout = db.layouts[layout_i];
        // Skip Linux Xbox HID when a better platform may exist / already scored.
        var xbox = gamepad_sdl_layout_is_linux_xbox(layout);
        var plat_i = platforms.indexOf(plat);
        if(plat_i < 0) plat_i = platforms.length;
        // Higher is better: prefer exact product, exact/early platform, non-Xbox.
        var score = 1000 - plat_i * 100;
        if(!via_alias) score += 50;
        if(!via_guid) score += 10;
        if(xbox)
        {
            // Only accept Linux Xbox HID when host is Linux; otherwise demote hard.
            if(platform && platform !== 'Linux') score -= 500;
            else score -= 20;
        }
        // Prefer rows that expose digital start or back (menu toggle).
        if(/(?:^|,)start:b\d+(?:$|,)/.test(layout)) score += 5;
        if(/(?:^|,)back:b\d+(?:$|,)/.test(layout)) score += 3;
        // Prefer button triggers over axis triggers (axis LT/RT often sit on a2/a3
        // in Mac HID and get confused with sticks when rightx is also a2).
        if(/(?:^|,)lefttrigger:b\d+(?:$|,)/.test(layout)) score += 20;
        if(/(?:^|,)righttrigger:b\d+(?:$|,)/.test(layout)) score += 20;
        if(/(?:^|,)lefttrigger:a\d+(?:$|,)/.test(layout)) score -= 15;
        if(/(?:^|,)righttrigger:a\d+(?:$|,)/.test(layout)) score -= 15;
        // Prefer left stick bindings (movement source).
        if(/(?:^|,)leftx:a\d+(?:$|,)/.test(layout)
            && /(?:^|,)lefty:a\d+(?:$|,)/.test(layout))
            score += 8;
        if(score > best_score)
        {
            best_score = score;
            best = { layout_i: layout_i, matched_platform: plat, matched_product: prod };
        }
    }

    // 1) ids: platform × product (incl. aliases)
    for(var pi = 0; pi < platforms.length; pi++)
    {
        var plat = platforms[pi];
        for(var qi = 0; qi < products.length; qi++)
        {
            var prod = products[qi];
            var id_key = plat + '|' + vendor + '|' + prod;
            if(typeof db.ids[id_key] === 'number')
                consider(plat, prod, db.ids[id_key], qi > 0, false);
        }
    }

    // 2) GUID miss path: scan guids with matching vid/pid (and aliases)
    if(db.guids)
    {
        var guid_keys = Object.keys(db.guids);
        for(var gi = 0; gi < guid_keys.length; gi++)
        {
            var guid = guid_keys[gi];
            var vp = gamepad_sdl_guid_vendor_product(guid);
            if(!vp || vp.vendor !== vendor) continue;
            var gprod_i = products.indexOf(vp.product);
            if(gprod_i < 0) continue;
            // GUID alone has no platform; attribute to best available ids platform
            // for this vid/pid, else the host platform label.
            var attrib = platform || '';
            for(var pj = 0; pj < platforms.length; pj++)
            {
                var pk = platforms[pj] + '|' + vendor + '|' + vp.product;
                if(typeof db.ids[pk] === 'number')
                {
                    attrib = platforms[pj];
                    break;
                }
            }
            consider(attrib || 'Linux', vp.product, db.guids[guid], gprod_i > 0, true);
        }
    }

    return best;
}

function gamepad_sdl_match_pad(gp: Gamepad, db: GamepadSdlDb): GamepadSdlRemap | null
{
    if(!gp) return null;
    // True browser remaps keep the standard path. Ultimate “fake standard”
    // (Select/Start still at b10/b11) still needs an SDL row.
    if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp))
        return null;

    var identity = gamepad_identity(gp);
    gamepad_load_sdl_cfg_store();
    var cached = gamepad_sdl_cfg_mem[identity];
    if(cached)
    {
        if(gamepad_sdl_remap_is_sane(cached)) return cached;
        delete gamepad_sdl_cfg_mem[identity];
        gamepad_save_sdl_cfg_store();
        delete gamepad_sdl_tried[identity];
    }
    if(gamepad_sdl_tried[identity]) return null;
    gamepad_sdl_tried[identity] = true;

    var ids = gamepad_parse_vendor_product(gp.id || '');
    if(!ids.vendor || !ids.product) return null;
    var platform = gamepad_sdl_platform();
    var resolved = gamepad_sdl_resolve_layout(db, ids.vendor, ids.product, platform);
    if(resolved.layout_i < 0) return null;
    var remap = gamepad_parse_sdl_layout(db.layouts[resolved.layout_i], {
        vendor: ids.vendor,
        product: ids.product,
        platform: resolved.matched_platform || platform || '',
        name: ids.name || gp.id || '',
    });
    // Refuse empty menu mapping or stick/trigger collisions.
    if(!gamepad_sdl_remap_is_sane(remap))
        return null;
    gamepad_persist_sdl_remap(identity, remap);
    // Drop any RT/rail cal left from the pre-match standard path.
    try { reset_gamepad_non_stick_axis_cal(gp); } catch (_e) { /* ignore */ }
    return remap;
}

/**
 * Synchronous remap lookup for polling. Uses persisted / in-memory match only;
 * kicks a lazy DB load when missing so the next frames can pick it up.
 */
function gamepad_remap_for(gp: Gamepad | null | undefined): GamepadSdlRemap | null
{
    if(!gp) return null;
    if(gp.mapping === 'standard' && !gamepad_8bitdo_raw_menu_eligible(gp))
        return null;
    var identity = gamepad_identity(gp);
    gamepad_load_sdl_cfg_store();
    var hit = gamepad_sdl_cfg_mem[identity];
    if(hit)
    {
        if(gamepad_sdl_remap_is_sane(hit)) return hit;
        delete gamepad_sdl_cfg_mem[identity];
        gamepad_save_sdl_cfg_store();
        delete gamepad_sdl_tried[identity];
    }
    if(gamepad_sdl_db)
        return gamepad_sdl_match_pad(gp, gamepad_sdl_db);
    gamepad_sdl_note_present(gp);
    return null;
}
