/*
 * SPDX-FileCopyrightText: 2024-2026 Pagefault Games
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import { existsSync } from "node:fs";
import { defineConfig, loadEnv, type PluginOption, type UserConfig, type UserConfigFnPromise } from "vite";

/**
 * Default config object used for both Vitest and local dev runs.
 */
export const sharedConfig: UserConfigFnPromise = async ({ mode }) => {
  const opts = {
    clearScreen: false,
    appType: "mpa",
    build: {
      sourcemap: mode !== "production",
      chunkSizeWarningLimit: 10000,
      minify: "oxc",
      manifest: true,
      rolldownOptions: {
        // TODO: Review if we even need this anymore in v8.0
        onwarn(warning, defaultHandler) {
          // Suppress "Module level directives cause errors when bundled" warnings
          if (warning.code === "MODULE_LEVEL_DIRECTIVE") {
            return;
          }
          defaultHandler(warning);
        },
        checks: {
          // For some stupid reason, Phaser uses direct eval when loading scene classes, producing errors for a method
          // that we actively never use
          eval: false,
        },
        // Enable more aggressive tree-shaking for production builds, but disable them during dev builds (including the beta site)
        // to ensure removing statements does not mask hidden errors.
        treeshake: {
          manualPureFunctions: mode === "production" ? ["console.debug", "console.log"] : [],
          propertyReadSideEffects: mode === "production" ? false : "always",
          unknownGlobalSideEffects: mode !== "production",
          // TODO: This one is a bit iffy (hence why I'm disabling it for now)
          // propertyWriteSideEffects: mode === "production" ? false : "always",
        },
        // TODO: Look into configuring more rolldown options for smaller bundle size
        output: {
          keepNames: true,
          // Needed to prevent import timing issues with the phaser3 rex plugins
          strictExecutionOrder: true,
          minify:
            mode === "development"
              ? "dce-only"
              : {
                  mangle: { keepNames: true },
                  compress: { keepNames: { class: true, function: true } },
                },
        },
      },
    },
    resolve: {
      tsconfigPaths: true,
    },
    plugins: [] as PluginOption[],
  } satisfies UserConfig;

  if (!process.env.MERGE_REPORTS) {
    opts.plugins = [
      (await import("./plugins/vite/vite-minify-json-plugin.ts")).minifyPublicJsonFiles(),
      (await import("./plugins/vite/namespaces-i18n-plugin.ts")).LocaleNamespace(),
      (await import("unplugin-inline-enum/vite")).default({ scanDir: "src" }),
      (await import("./plugins/vite/static-shell-plugin.ts")).staticShellPlugin(),
    ];
    // Local only: lets Bridge/bridge.sh drive the running game (see src/dev-bridge/dev-bridge.ts)
    if (mode === "development" && loadEnv(mode, process.cwd()).VITE_DEV_BRIDGE === "1") {
      opts.plugins.push((await import("./plugins/vite/dev-bridge-plugin.ts")).devBridgePlugin());
    }
  }
  return opts;
};

// biome-ignore lint/style/noDefaultExport: required for Vite
export default defineConfig(async config => {
  const { mode, command } = config;
  const envPort = Number(loadEnv(mode, process.cwd()).VITE_PORT);
  const shared = await sharedConfig(config);

  return {
    ...shared,
    // Local fork (2026-11-22): the Session Editor (the user: "포켓로그와는 또 다른 앱, prsv파일을 읽고 해석이 가능하며 …")
    // is a second page of the build: editor.html (src/editor/main.ts) lands in dist next to index.html, its code in
    // assets/editor-*.js / .css, and the offline app opens it as its own window. The dev server serves /editor.html
    // without this. It is personal only for now ("1차는 개인용"): the public edition zip leaves those files out
    // (offline-app/make_edition_zip.py PERSONAL_ONLY) and the published source leaves editor.html and its code out
    // (prepare.py / sync_repo.py EDITOR_SOURCE), so the page is only built where editor.html is.
    build: {
      ...shared.build,
      rolldownOptions: {
        ...shared.build?.rolldownOptions,
        input: existsSync("editor.html") ? { index: "index.html", editor: "editor.html" } : { index: "index.html" },
      },
    },
    base: "",
    publicDir: command === "serve" ? "assets" : false,
    server: {
      port: Number.isNaN(envPort) ? 8000 : envPort,
    },
  } satisfies UserConfig;
});
