---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Remove the build worker's `POST /warnings` channel and the `aula web` warnings endpoint. Timing warnings stay on `aula check` and `aula preview`; the player still does not show them. Static/Pages builds no longer attempt that POST (which GitHub Pages answered with 405 and crashed the app).
