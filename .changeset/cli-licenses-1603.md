---
"@beff/aula-cli": patch
---

Ship the license notices of the third-party code in the CLI: Skia PathOps, MathJax, mhchemParser and the `@jridgewell` packages in `dist/licenses/`. `aula site` writes `third-party-licenses.md` into each site, with the licenses of the packages that the page inlines, and `third-party-licenses/` with the notices of the engine wasm (Skia PathOps, eSpeak NG, the fonts), the G2P data and the Phonon runtime.
