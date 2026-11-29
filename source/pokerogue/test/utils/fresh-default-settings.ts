/**
 * Local fork (2026-11-27, 2.0.0 merge): the default settings as the code defines them, read from a fresh copy of
 * `src/system/settings/default-settings.ts`. The imported `defaultSettings` is the live settings' own (the settings
 * manager keeps its objects as the current settings, and the test helper's updates write into them), so tests of a
 * default read this copy instead.
 *
 * The copy is that one module evaluated again under its own id (a query after its path); everything it imports stays
 * the cached instance. It replaces `vi.resetModules()`, which the 11-27 move window tests used: the tests run with
 * `isolate: false`, so the reset cleared every cached module of the worker, and the next test file in it evaluated
 * Phaser again with the mocked canvas and could not load ("context.putImageData is not a function"; 310 of 628 files
 * in the first full run of 2.0.0).
 */

import type { defaultSettings } from "#system/default-settings";

/** How many copies were made (each one gets its own module id) */
let copies = 0;

/** A fresh copy of the default settings (nothing written into it by the settings or other tests) */
export async function getFreshDefaultSettings(): Promise<typeof defaultSettings> {
  copies++;
  const path = `../../src/system/settings/default-settings.ts?fresh-defaults=${copies}`;
  const module: typeof import("#system/default-settings") = await import(/* @vite-ignore */ path);
  return module.defaultSettings;
}
