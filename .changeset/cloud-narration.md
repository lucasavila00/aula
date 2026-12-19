---
"@beff/aula-cloud": minor
"@beff/aula-cli": minor
"@beff/aula-player": minor
---

aula-cloud has the voice **Cloud** (`cloud/voice`): Cloudflare AI speaks it, with the model and the speaker of the language of the install from one table in the Worker (`@cf/deepgram/aura-2-en` / `pandora` for `en`, `@cf/deepgram/aura-2-es` / `aquila` for `es`, `google/gemini-3.8-flash-tts` / `Kore` for `pt-BR`). The build of a commit has a new step, `narration`, after `aula check`: it makes each cue that R2 does not have, at `cues/<sha256 of the cue key>`, and `list` shows its progress (`building: narration, 12/40 cues`). The player of a narrated site lists Cloud and reads its cues; a play calls no model. A failed call of Cloudflare AI fails the build at `narration`. An `en` or `es` install uses Workers AI and needs no credits; a `pt-BR` install loads AI Gateway credits. `npx aula-cloud wrangler --dev` binds `AI` to a fake model of the Worker, for `wrangler dev`.

The CLI has the command `aula narrate <url>`, which only the build of aula-cloud runs. `aula site`, `aula web` and `aula export` do not have `cloud/voice`: `aula export --voice cloud/voice` is the error "only aula-cloud speaks cloud/voice".
