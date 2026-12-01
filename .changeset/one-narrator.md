---
"@beff/aula-cli": minor
---

The web app has no settings dialog. Each build keeps its one narrator: `aula web` narrates with its own `POST /speak`, and the Pages site with Kokoro on WebGPU. `POST /speak` no longer sends CORS headers, so another origin cannot use it.
