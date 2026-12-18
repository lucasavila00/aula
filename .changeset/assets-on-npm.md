---
"@beff/aula-cli": minor
---

The CLI gets the weight files of the voices, the Phonon files, the taggers and the music stems from npm packages on the npm registry (`@beff/aula-voice-en`, `@beff/aula-voice-pt-br`, `@beff/aula-voice-es-419`, `@beff/aula-phonon`, `@beff/aula-tagger-pt-br`, `@beff/aula-tagger-es` and `@beff/aula-ost`). It connects to no other host for them, so `aula check` works where the network reaches only the npm registry. A missing file downloads its whole package one time into the asset cache, and the CLI checks the SHA-256 of each file. The pages still get the files from `aula.lucasavila.com`, or from the site with `--copy-assets`.
