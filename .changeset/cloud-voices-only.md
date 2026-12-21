---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
"@beff/aula-method": patch
"@beff/aula": patch
---

aula-cloud builds only a repository whose `aula.json` sets `cloud`: the step `site` refuses another with `aula.json has no cloud: set "cloud": "<APP_URL>"`. A cloud build pre-narrates only cloud voices. A local voice (`aula/…`, `phonon/…`) narrates live in the full player, so its cues are work and storage for nothing. When `aula.json` sets `cloud`, `aula check` and `aula site` refuse a local voice in `preNarrators` with `cloud-local-pre-narrator`. The narration step of aula-cloud and the MCP tool `narrators` refuse it too, before any narration. The web app offers only cloud voices as narrators. The examples and the error hints name only cloud voices.
