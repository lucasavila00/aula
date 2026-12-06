---
"@beff/aula-cli": patch
"@beff/aula": patch
"@beff/aula-method": patch
---

Web app: Safari keeps the click's `AudioContext.resume()` while the context is interrupted. Play does not replace that call after an await, and concurrent unlocks share one wait.
