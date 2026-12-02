---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

aula has one narrator now: aula-voice, on every machine, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P in the engine as its text front end.

- Kokoro is removed: Kokoro on MLX (the CLI on Apple Silicon, with uv and Python), Kokoro on the CPU and Kokoro on WebGPU (the web app). The narration needs only Node.
- The CLI has no native inference code. `onnxruntime-node` is no longer a dependency of `@beff/aula-cli`, so the install has no install script and does not download the 245 MB NuGet package of CUDA providers on Linux x86-64. The install is approximately 290 MB smaller on each platform.
- The model is the raw model of the release v0.1.1 of aula-voice (`model.safetensors` and `config.json`, approximately 34 MB), pinned by URL, size and SHA-256. aula makes the engine's weight file from it and checks its SHA-256. The CLI does it on first use, in `~/.cache/aula/models/aula-voice/`. The web app's build does it and puts the weight file in the site. The model card of the release has the licenses of the model and of its training data.
- The web app has no narrator setting: `aula web` speaks with the narrator of the server, and the GitHub Pages build speaks with aula-voice in the browser. Both run the same model call, so they give the same word times.
- The clock of `check`, `preview` and `timeline` is the model's own durations: aula gets the word times from them, with no audio.
- A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first, because no training clip is longer than 15 seconds.
- The model has no noise input: the same text gives the same audio on every run.
- `aula tokens` reads Kokoro's token table from the code and downloads nothing. Its output is the same.
- The narration of a project sounds different, and its word times change.
