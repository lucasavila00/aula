---
"@beff/aula": patch
---

The web app keeps the viewer's picked voice for each language (#1528): `aula.narrator.en`, `aula.narrator.pt-BR` and `aula.narrator.es-419` instead of one `aula.narrator` for every language. The sites of every language share one origin, so before, a voice picked on the English site (Hugh) showed on the Portuguese site, where it does not speak, and the player quietly used the recommended voice. A kept voice that does not speak the language of the root is now ignored, and a picked voice that does not speak the language of the video is an error instead of a quiet fallback. The old `aula.narrator` key is no longer read: a viewer picks the voice again once on each language's site. The other settings keep their keys.
