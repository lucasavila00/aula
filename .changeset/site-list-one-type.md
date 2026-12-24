---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The site list of `aula build` (`site-<hash>.json`) is one Rust type. Its JSON, its TypeScript type and the parser of the player come from that type, so a new field of a voice cannot be missing from the list.

- The list has no `paths`: each video in it has its `bundle` and its `manifest`, and the hosted files are in `hosted`.
- The catalog of the engine is `engine.catalog`, not `engine.site.catalog()`. The arrays of `NarrationCatalog`, `Voice`, `LanguageInfo`, `LanguageFiles`, `MusicTrack` and `MusicInstrument` are read-only.
