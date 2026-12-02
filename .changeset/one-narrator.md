---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

aula has one narrator now: tiny-voca, on every machine. Kokoro is removed: Kokoro on MLX (the CLI on Apple Silicon, with uv and Python) and Kokoro on WebGPU (the web app). The web app has no narrator setting: `aula web` speaks with the narrator of the server, and the GitHub Pages build speaks with tiny-voca in the browser. The narration needs only Node. `aula tokens` stays, with the same output.
