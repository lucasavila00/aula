---
"@beff/aula-cli": minor
---

Prebuild one canonical workspace bundle (`bundle.json`) in `aula site` and `aula web`, remove raw folder opening ("Open a folder") from the Pages web app, and lazy-load `esbuild-wasm` in the browser only when opening `.zip` bundles (issue #592).
