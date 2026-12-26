---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

`aula build --help` and `METHOD.md` now show a site on the computer with `npx -y serve --listen 8000 <folder>`, not with Python's server. Python's server does not answer range requests, so the page of an `aula build --prebuilt` site stopped with an error there. The new command works for each site of `aula build`.
