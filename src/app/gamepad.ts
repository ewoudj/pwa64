// @ts-nocheck
/**
 * Web Gamepad API helpers for C64 digital joysticks.
 *
 * Pattern mirrors the Videopac host (`web/src/host/gamepad.ts`):
 *   - Left/right sticks + D-pad → 4-way digital
 *   - Face / shoulder / trigger / stick-click → primary fire
 *   - Parked unused axes (stuck at ±1) are ignored until seen near centre
 *
 * Host WASM exposes a single fire line (PRESS_FIRE / RELEASE_FIRE). Extra
 * face buttons share that primary fire; there is no secondary fire channel.
 */

const GAMEPAD_DEAD = 0.42;

/** Standard layout buttons that count as fire (excludes Select/Start/D-pad). */
const GAMEPAD_FIRE_BUTTONS = [0, 1, 2, 3, 4, 5, 6, 7, 10, 11];

/** Axis indices observed near centre — unused axes often park at -1.0. */
var gamepad_axis_live: Map<string, boolean[]> = new Map();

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

function gamepad_axis(gp: Gamepad, i: number): number
{
    if(i >= gp.axes.length) return 0;
    var v = gp.axes[i];
    if(typeof v !== 'number' || !Number.isFinite(v)) return 0;

    var flags = gamepad_axis_live.get(gamepad_live_key(gp));
    if(!flags)
    {
        flags = [];
        gamepad_axis_live.set(gamepad_live_key(gp), flags);
    }
    if(Math.abs(v) < 0.55) flags[i] = true;
    if(!flags[i] && Math.abs(v) > 0.9) return 0;
    return v;
}

/** True when a Port 1/2 value is a Web Gamepad API index. */
function is_gamepad_port(value: any): boolean
{
    if(value == null || value === '') return false;
    return /^\d+$/.test(String(value));
}

function read_gamepad_stick(gp: Gamepad): GamepadStickState
{
    var lx = gamepad_axis(gp, 0);
    var ly = gamepad_axis(gp, 1);
    var rx = gp.axes.length > 2 ? gamepad_axis(gp, 2) : 0;
    var ry = gp.axes.length > 3 ? gamepad_axis(gp, 3) : 0;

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
    gamepad_axis_live.delete(gamepad_live_key(gp));
}

function prune_gamepad_axis_live(): void
{
    var alive = new Set(connected_gamepads().map(gamepad_live_key));
    gamepad_axis_live.forEach(function(_flags, key) {
        if(!alive.has(key)) gamepad_axis_live.delete(key);
    });
}
