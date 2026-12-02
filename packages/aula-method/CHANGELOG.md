# @beff/aula-method

## 0.1.0

### Minor Changes

- e229265: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

- e229265: `@beff/aula-method` is one way to make a narrated explainer video with aula. The core packages never import it.

  - `SKILL.md`: the production steps and a brief for each role (writer, animator, reviewers).
  - `RULES.md`: the rules for scripts, storyboards and pictures. `REVIEW.md`: the review rubric.
  - `` paragraph`mechanism`({ sources }, check?) ``: the checks of the rules that a program can check. Each paragraph has its sources (each path must be a file) and its mechanism. A text on screen has at most three words and does not repeat the narration. A dashed shape has an attribution text near it. About eight labels on screen at most. The video ends with a recap paragraph. A kit adds its own checks with `check`.

### Patch Changes

- 6adceb5: aula has one narrator now: aula-voice, on every machine, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P in the engine as its text front end.

  - Kokoro is removed: Kokoro on MLX (the CLI on Apple Silicon, with uv and Python), Kokoro on the CPU and Kokoro on WebGPU (the web app). The narration needs only Node.
  - The CLI has no native inference code. `onnxruntime-node` is no longer a dependency of `@beff/aula-cli`, so the install has no install script and does not download the 245 MB NuGet package of CUDA providers on Linux x86-64. The install is approximately 290 MB smaller on each platform.
  - The model is the raw model of the release v0.1.1 of aula-voice (`model.safetensors` and `config.json`, approximately 34 MB), pinned by URL, size and SHA-256. aula makes the engine's weight file from it and checks its SHA-256. The CLI does it on first use, in `~/.cache/aula/models/aula-voice/`. The web app's build does it and puts the weight file in the site. The model card of the release has the licenses of the model and of its training data.
  - The web app has no narrator setting: `aula web` speaks with the narrator of the server, and the GitHub Pages build speaks with aula-voice in the browser. Both run the same model call, so they give the same word times.
  - The clock of `check`, `preview` and `timeline` is the model's own durations: aula gets the word times from them, with no audio.
  - A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first, because no training clip is longer than 15 seconds.
  - The model has no noise input: the same text gives the same audio on every run.
  - `aula tokens` reads Kokoro's token table from the code and downloads nothing. Its output is the same.
  - The narration of a project sounds different, and its word times change.

- Updated dependencies [e229265]
- Updated dependencies [e229265]
- Updated dependencies [8b9355d]
- Updated dependencies [e229265]
- Updated dependencies [e229265]
  - @beff/aula@0.1.0
