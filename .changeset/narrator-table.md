---
"@beff/aula-cli": patch
---

Voices: one table, `NARRATORS`, keyed by the voice id (`"aula-voice"`, `"phonon/hugh"`), holds the facts of each voice: its engine, its language, its name, its gender and its description (#1040). The ids do not change. The player's dialog of the voices groups the voices by the language of this table. The kept narrator setting of the player (`aula.narrator`) changes from `{ _tag: "picked", engine, language, voice }` to `{ _tag: "picked", narrator: "phonon/hugh" }`. The player ignores a kept id that is not in the table, and the key stays. A setting of the old shape is ignored too, so the player uses the recommended voice until you pick a voice again.
