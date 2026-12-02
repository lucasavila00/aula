---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The narrator is now aula-voice: Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It takes the place of tiny-voca, in the CLI and in the web app. It runs on aula's engine (aula-tts), with misaki's British G2P in the engine as its text front end.

- The weight file is the release v0.1.0 of aula-voice, pinned by URL and SHA-256. The CLI downloads it on first use into `~/.cache/aula/models/aula-voice/`. The web app's build puts it in the site. The model card of the release has the licenses of the model and of its training data.
- A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first, because no training clip is longer than 15 seconds.
- The model has no noise input: the same text gives the same audio on every run.
- `aula tokens` reads Kokoro's token table from the code and downloads nothing. Its output is the same.
- The narration of a project sounds different, and its word times change.
