# Architectural & Implementation Decisions

- **Package manager (`npm`)**: Used `npm` because `docs/MANUAL-TEST.md` specifies `npm run build` and npm 10.9.0 is preinstalled.
- **Vite multi-entry build via `scripts/build.mjs`**: Built `content` and `background` as separate Vite IIFE bundles (`inlineDynamicImports: true`) instead of extension bundler plugins so MV3 CSP and dynamic imports never break.
- **GitHub identity for commits**: Configured repo-local git author as `Uunan <130003858+Uunan@users.noreply.github.com>` to match the GitHub account without exposing private email.
- **Playwright version (`1.49.1`)**: Pinned `@playwright/test` to `1.49.1` because newer Playwright releases dropped prebuilt Chromium downloads for `mac12-arm64`.
