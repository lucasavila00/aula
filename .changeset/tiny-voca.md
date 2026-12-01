---
"@beff/aula-cli": patch
---

The web app has a second narrator, tiny-voca (`n4ze3m/tiny-voca`, Apache-2.0), with the American English voices F2 and M2. It runs on WebAssembly in the browser, with no WebGPU. In the Pages build, add `?narrator=tiny-voca-f2` or `?narrator=tiny-voca-m2` to the address. Kokoro stays the default narrator and the clock of `aula check`.
