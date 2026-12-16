# Licensing of Code, Documentation, and Media Assets

> **Owner confirmation note:** The default licensing structure below uses `[YOUR FULL NAME]` (`2026`) as a placeholder for the copyright holder. The project owner should confirm their legal name and verify that CC BY 4.0 is their intended license for non-code documentation and self-created demo/evaluation data before public release.

---

## 1. Software Source Code — Apache License 2.0

All original software source code, scripts, build configurations, and automated tests in this repository are licensed under the **Apache License, Version 2.0**:

- Full license text: [../LICENSE](../../LICENSE)
- Attribution notice: [../NOTICE](../../NOTICE)
- Upstream SPDX reference: https://www.apache.org/licenses/LICENSE-2.0

Third-party npm packages installed during development and build remain under their respective upstream open-source licenses; see [../THIRD_PARTY_LICENSES.md](DEPENDENCY_LICENSE_INVENTORY.md) and [../CREDITS.md](../THIRD_PARTY_LICENSES.md).

---

## 2. Documentation & Self-Created Non-Code Material — CC BY 4.0 (Owner Default)

Unless otherwise marked in an individual file or pack `manifest.json`, original documentation (`README.md`, `docs/*.md`), self-created evaluation annotations, and self-created demo fixtures (`web/public/packs/demo-mock/manifest.json` and `web/public/packs/demo-mock/slides/s1.svg`–`s3.svg`) authored by `[YOUR FULL NAME]` (2026) are made available under the **Creative Commons Attribution 4.0 International License (CC BY 4.0)**:

- License deed & legal code: https://creativecommons.org/licenses/by/4.0/
- Summary: You are free to share and adapt the material for any purpose, provided you give appropriate credit, provide a link to the license, and indicate if changes were made.

---

## 3. Third-Party Lecture Packs & Media Provenance Policy

1. **Per-pack license declaration:** Every lecture pack under `web/public/packs/<id>/manifest.json` includes a required `lecture.license` string displayed on the Library card and inside the player.
2. **Retaining upstream terms:** Any third-party lecture video, audio recording, caption file, or slide deck added to a local or hosted pack retains its original copyright and license terms and is **not** relicensed under Apache-2.0 or CC BY 4.0 by this repository.
3. **Current repository media audit:**
   - Zero third-party video (`.mp4`, `.webm`) or audio (`.mp3`, `.wav`) recordings are committed in this repository.
   - `web/public/packs/demo-mock/` contains only original mock JSON metadata and three small project-authored SVG diagrams (`s1.svg`, `s2.svg`, `s3.svg`).
   - `web/public/icons/lecture-192.png`, `lecture-512.png`, and `lecture-maskable.png` were generated within the project for PWA manifest verification.
   - `web/public/favicon.ico` originates from the initial TanStack Start / Lovable project template; the owner should confirm its redistribution status or replace it with a project-generated `.ico` derived from `web/public/icons/lecture-192.png` before final public release.
   - No font files (`.woff`, `.woff2`, `.ttf`) are vendored in the repository; Atkinson Hyperlegible and Lexend (both SIL Open Font License 1.1) are loaded from Google Fonts.
