---
"@beff/aula-cli": patch
---

`aula web`: the page has no status line. The loads and the build are fast, so the line only flashed. The workers write the load times to the browser console (`aula: narrator model loaded in 1.2 s`, `aula: esbuild loaded in 0.3 s`). A real failure still shows the error.
