---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The narrator is now aula-voice: Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It takes the place of tiny-voca, in the CLI and in the web app. It runs on aula's engine (aula-tts), with misaki's British G2P in the engine as its text front end.

- The model is the raw model of the release v0.1.1 of aula-voice (`model.safetensors` and `config.json`), pinned by URL, size and SHA-256. aula makes the engine's weight file from it and checks its SHA-256. The CLI does it on first use, in `~/.cache/aula/models/aula-voice/`. The web app's build does it and puts the weight file in the site. The model card of the release has the licenses of the model and of its training data.
- A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first, because no training clip is longer than 15 seconds.
- The model has no noise input: the same text gives the same audio on every run.
- `aula tokens` reads Kokoro's token table from the code and downloads nothing. Its output is the same.
- The narration of a project sounds different, and its word times change.
