---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": patch
"@beff/aula": patch
---

A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. The narration step of aula-cloud and the MCP tool `narrators` refuse a local voice in `preNarrators` for every repository, before any narration. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse it too, with `cloud-local-pre-narrator`. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.
