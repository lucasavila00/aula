---
"@beff/aula-cli": patch
---

The web app has a second narrator, tiny-voca (`n4ze3m/tiny-voca`, Apache-2.0), with the American English voices F2 and M2. It runs on WebAssembly in the browser, with no WebGPU. The Pages build uses tiny-voca with the male voice by default. `aula web` uses Kokoro on its server by default. Each lists the other narrators under **Narrator** in the sidebar. Kokoro stays the clock of `aula check`.
