---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`@beff/aula` exports the music and tagger types of the narration catalog (`BedDucks`, `BedMix`, `LanguageFiles`, `MusicInstrument`, `MusicTrack` and `PageMusic`). The engine build writes its generated constants and sampler exports before any module imports them, so a clean build completes.
