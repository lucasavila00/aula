---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

The voices whose speech is made before a person watches are now called the prebuilt voices of a video. The names in the code follow:

- The theme field `theme.narration.preNarrators` is now `theme.narration.prebuiltVoices`.
- The error `narrator-not-pre-narrated` is now `narrator-not-prebuilt`, and `voice-not-prepared` is now `voice-not-on-cloud`.
- In the catalogue, the field `prepare` of a voice is now `cloud`, and its type `Prepare` is now `CloudSpeech`.
- In the metadata of `aula build` and in the host data, `preNarrators` is now `prebuiltVoices`. In the host data, `narration` is now `prebuilt`.
