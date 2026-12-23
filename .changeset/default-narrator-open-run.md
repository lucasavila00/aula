---
"@beff/aula": patch
---

`m.theme.narration.narrator` reads the default voice from the open aula run. Outside a run, it gives the error "the authoring API (m.\*) ran outside an aula run", as `m.Circle()` does, in place of an empty voice id or the voice of a closed run. As a result, `m.mergeTheme(m.theme, part)` also needs an open run. A theme part without `m.theme` does not. The `aula` commands and the player load a video in an open run.
