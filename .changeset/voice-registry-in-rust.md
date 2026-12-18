---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The narration languages and the voices are one registry in Rust, which the engine gives as its catalog (`site.catalog()`, `site.voiceFiles`, `site.runVoice`). TypeScript has no table of its own: `NARRATORS`, `VOICES`, `NARRATION_LANGUAGES`, `speaks` and `CHUNK_WORDS` are gone. `Voice` is the record of a voice in the catalog (id, name, gender, locale, license, files), and a narrator is its id, a `string`. Read a voice with `catalogVoice(catalog, id)` and a language with `catalogLanguage(catalog, language)`. The `NarrationLanguage` of the code is `"en" | "pt-br" | "es"`; `aula.json` keeps `"en"`, `"pt-BR"` and `"es"`. A wrong `language` in `aula.json` is now `(language) expected one of "en", "pt-BR", "es", received: "fr"`. The site page reads the catalog from the site bundle, and its data names the aula-voice weight file and the voices of the site in its language.
