# Architectural & Implementation Decisions

- **Package manager (`npm`)**: Used `npm` because `docs/MANUAL-TEST.md` specifies `npm run build` and npm 10.9.0 is preinstalled.
- **Vite multi-entry build via `scripts/build.mjs`**: Built `content` and `background` as separate Vite IIFE bundles (`inlineDynamicImports: true`) instead of extension bundler plugins so MV3 CSP and dynamic imports never break.
- **GitHub identity for commits**: Configured repo-local git author as `Uunan <130003858+Uunan@users.noreply.github.com>` to match the GitHub account without exposing private email.
- **Playwright version (`1.49.1`)**: Pinned `@playwright/test` to `1.49.1` because newer Playwright releases dropped prebuilt Chromium downloads for `mac12-arm64`.
- **Localhost test host mapping**: In `__SADDLE_TEST__` builds, `localhost` URLs map by path prefix (`/gemini`, `/claude`, `/aistudio`, default `/chatgpt`) with separate `hostKey`s so per-host preferences can be tested independently per mock host.
- **Shadow DOM styling (`?inline` CSS)**: Imported `styles.css?inline` into the Preact bundle and rendered inside a `<style>` tag in the Shadow Root to isolate styles from host pages while keeping Trusted Types compliance.
- **OPFS test directory picker**: In `__SADDLE_TEST__` builds, `pickProjectDirectory()` returns `navigator.storage.getDirectory().getDirectoryHandle(name)` so Playwright tests can seed and inspect project files via the real `FileSystemDirectoryHandle` API.
- **Backup history manifest**: Each backup batch under `.saddle/history/<timestamp>-t<turn>/` stores a `_manifest.json` file recording created/overwritten/deleted entries so undo cleanly removes newly created files as well as restoring overwritten/deleted ones.
