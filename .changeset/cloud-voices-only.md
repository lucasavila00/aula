---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": patch
"@beff/aula": patch
---

When `aula.json` sets `cloud`, a video pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The examples and the error hints name only cloud voices.
