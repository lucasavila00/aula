---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The site list of `aula site` no longer includes the files of a Phonon voice in a language that it does not speak. aula-cloud mirrors the hosted files of `aula/aula`, the voices in `bundle.voices` of `aula.json` when it lists them, and the stems, so a build does not get every voice file of the catalogue.
