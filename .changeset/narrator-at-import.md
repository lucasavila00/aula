---
"@beff/aula": patch
---

A theme part with a `narration.narrator` can be written at import again (`m.mergeTheme(theme, { narration: { narrator: "phonon/maeve" } })` in a module), with no run. The id is checked against the engine's voices when the run resolves the video: a wrong id is still `voice-unknown` at the AulaVideo call.
