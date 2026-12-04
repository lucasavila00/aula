---
"@beff/aula": patch
---

Prebuild `gb_gold.json` and `gb_silver.json` into zero-copy front-coded binary tables (`front_nofence B=32`) so `G2p::new()` avoids runtime JSON parsing and `HashMap` expansion.
