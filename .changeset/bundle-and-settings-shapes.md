---
"@beff/aula-cli": minor
"@beff/aula-method": patch
"@beff/aula": patch
---

The manifest of a video bundle (`aula-bundle-<hash>.json`) has no `format`: the player reads only a bundle of its own version of aula, which `aula` gives. The player keeps the picked voice as `{ "narrator": "phonon/hugh" }` in `aula.narrator`. A file of the update notice that does not parse makes the CLI ask npm again.
