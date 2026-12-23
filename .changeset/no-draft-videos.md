---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula has no draft videos: `check`, `build` and the other commands use each video in `videos`. The field `draft` of `AulaVideo` and the option `--include-drafts` are removed, and each gives an error. To keep a video out of a site, remove its line from `videos` and its import. Keep work that is not complete on a branch.
