---
"@beff/aula-cli": minor
---

The `aula` program runs the voice model and the G2P model as native code, with AVX2 or NEON, and speaks several sentences at the same time. Before, they ran as WebAssembly, one sentence after the other. For one video with an empty voice cache, `aula build --prebuilt` takes 8.5 s in place of 42.6 s, and `aula check` takes 1.5 s in place of 2.9 s. The page still uses the WebAssembly. The speech of the program is near that of the page, not equal byte for byte.
