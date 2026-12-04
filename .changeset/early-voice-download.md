---
"@beff/aula-cli": patch
---

The web app starts to download the narrator model (aula-voice, 34 MB) at the first byte of `index.html`, in parallel with esbuild and the engine, and not after the engine loads. The splash shows the download from the start.
