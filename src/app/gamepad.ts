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
 * True when Standard Gamepad Start (button 9) is held — pause / settings.
 *
 * Must not treat raw HID layouts as standard: without `mapping === "standard"`,
 * index 9 is often an analogue trigger (RT/R2), which was opening the navbar.
 * Digital `.pressed` only — never axes, never value>0.5 (triggers 6/7), never
 * Select (8).
 */
function gamepad_menu_button_pressed(gp: Gamepad | null | undefined): boolean
{
    if(!gp || !gp.buttons) return false;
    if(gp.mapping !== 'standard') return false;
    if(gp.buttons.length <= GAMEPAD_MENU_BUTTON) return false;
    var b = gp.buttons[GAMEPAD_MENU_BUTTON];
    return !!(b && b.pressed);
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
