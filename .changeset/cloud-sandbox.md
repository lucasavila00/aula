---
"@beff/aula-cli": minor
---

aula-cloud runs `aula build` and `aula mix` with `--isolation sandbox --cloud <its origin>`. The limits of a build, 4 GB and 15 minutes, are in aula itself. The environment variable `AULA_SERVER` is gone.
