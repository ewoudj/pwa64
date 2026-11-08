/**
 * Chips WASM loader removed — VirtualC64 is loaded via the self-hosted iframe
 * under /vc64/. This stub keeps import paths from breaking during the cutover.
 */

export type C64Native = Record<string, never>;

export function loadC64Module(): Promise<C64Native> {
  return Promise.reject(new Error('chips WASM removed; use C64Machine.start() (vc64web)'));
}

export function writeBytes(_m: C64Native, _data: Uint8Array): number {
  return 0;
}

export function freePtr(_m: C64Native, _ptr: number): void {}
