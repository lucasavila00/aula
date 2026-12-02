---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The narrator is aula-voice, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P as its text front end. The narration needs only Node: no Python and no native code.

- The model is the release v0.1.1 of aula-voice, pinned by URL, size and SHA-256. The npm package has no model file. The first command that narrates or times a video downloads the model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/`, checks the SHA-256 of each file, and makes the engine's weight file. `aula web` serves the weight file from this cache. The GitHub Pages build puts it in the site. The model card of the release has the licenses of the model and of its training data, and the attribution.
- The word times come from the model's own durations. `preview` and `timeline` use these durations as their clock, with no audio. The CLI and the browser run the same model call, so they give the same word times.
- A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first.
- The model has no noise input: the same text gives the same audio on every run.
