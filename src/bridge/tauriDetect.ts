/**
 * Tauri runtime probe. This file must not import `@tauri-apps/api`.
 * The API package is loaded only by `tauriBridge.ts`, and only after this
 * probe returns true, so a browser or a future Chromium host never pulls it in.
 */
export function isTauriRuntime(): boolean {
  const w = window as unknown as Record<string, unknown>
  return w.__TAURI_INTERNALS__ !== undefined || w.__TAURI__ !== undefined
}
