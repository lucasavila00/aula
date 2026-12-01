---
"@beff/aula-cli": patch
---

The `GET /changes` events of `aula web` have no data: each event says only that files changed. The `ChangeEvent` type is removed. The page already bundled the workspace again for each event and did not read the paths.
