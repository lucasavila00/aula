---
"@beff/aula-cloud": minor
---

`cloud/voice` picks the model and the speaker of the language of the install from one table in the Worker: `@cf/deepgram/aura-2-en` with `pandora` for `en`, `@cf/deepgram/aura-2-es` with `aquila` for `es`, and `google/gemini-3.8-flash-tts` with `Kore` for `pt-BR`. An `en` or `es` install uses Workers AI and needs no AI credits; a `pt-BR` install uses AI Gateway credits. A new model or speaker changes the cue key, so the next build makes new cues.
