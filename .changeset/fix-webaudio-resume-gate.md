---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

Web app: a later click starts a new audio unlock when an earlier out-of-gesture `resume()` is still waiting. Same-click play and document unlock still share one wait. Safari still keeps the click's pending `resume()` while interrupted.
