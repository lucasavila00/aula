---
"@beff/aula-cli": patch
---

Player: a pick of a speed during play no longer stops the page with the error "it would wait with no end". After a change of the speed, the build now starts to mix the chapters again before it sends its new state, so that state says that the build works (#1219).
