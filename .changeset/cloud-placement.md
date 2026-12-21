---
"@beff/aula-cloud": minor
---

`aula-cloud.jsonc` has the optional field `placement`: the cloud region that is nearest to the D1 database of the install, for example `"gcp:us-south1"`. The Worker then runs near its database, and the pages of an install whose database is far from its people load faster. `OPERATING.md` shows how to find the region.
