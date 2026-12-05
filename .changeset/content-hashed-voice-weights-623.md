---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator weight file uses a content-hashed name (`aula-voice-<hash>.avw`) in `aula site`, `aula web` and the page's early fetch, so the browser's HTTP cache cannot keep an old model after a deploy (#623).
