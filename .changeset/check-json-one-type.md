---
"@beff/aula-cli": patch
---

serde writes the JSON of `aula check --json` and `aula timeline --json` from one Rust type each. The fields and their names are the same. A length with no fraction is `3.0` in the text, and not `3`.
