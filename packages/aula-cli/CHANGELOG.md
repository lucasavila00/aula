# @beff/aula-cli

## 0.1.0

### Minor Changes

- e229265: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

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

- e229265: `aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

  - The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
  - The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
  - The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
  - A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
  - With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.

- e229265: The `aula` command. Each command takes the path of a project folder:

  - `check <folder> [<chapter> ...]`: every check that draws no frames.
  - `preview <folder> <out> [<chapter>[:<line>] ...]`: PNG pictures for review. For each chapter: `moves.md`, a still at the end of each move, a motion still each 0.5 seconds, and contact sheets. It prints the narration waits.
  - `export <folder> <file.mp4>`: the video as one MP4 file (H.264 and AAC, 1280 × 720, 30 fps). It runs `check` first, and an error or an open move stops it. It narrates in the same run. It needs `ffmpeg` on the `PATH`.
  - `web [<folder>] [--port N]`: the web app.
  - `bundle <folder> <file.zip>`: the project zip.
  - `script <folder>` and `timeline <folder> [<chapter> ...]`: the narration text, and each paragraph with its notes, its `say` rows and its moves.
  - `tokens`: Kokoro v1.0's token ids of texts on stdin, for the training data of the aula-voice narrator.

  aula keeps no narration on disk. The model files are in `~/.cache/aula/models/`. Narration and frame draws hold the heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. Command output has no times, so two runs print the same text. A closed output pipe (`aula preview … | head -1`) does not stop a command.

- e229265: `aula bundle <folder> <file.zip>` writes the project zip: the project folder at the root of the zip, and `node_modules/<name>/` for each package that the project imports, such as its kit. The web app opens the zip as it opens a folder. Send the zip when the receiver must edit the video. `bundle` stops when the project imports a file that is outside its folder and in no package.
- 8b9355d: The web app builds and plays the videos in the browser. It has two builds:

  - `aula web [<folder>]` shows each subfolder that has `index.ts`, and the folder itself. It reloads when a file changes, also a linked kit, and keeps the playback position. It also serves the narration API.
  - The GitHub Pages build opens a folder on your computer, a project zip, or a zip from a link (`?src=<URL>`).

  The narrator starts to load when the page opens. The status line names each step, with numbers: for example "Narrating chapter 1 of 9: downloading the narrator, 12 of 33 MB", then "cue 3 of 14". A step that does not change for 30 seconds gets "(longer than usual)".

  Playback starts after a few seconds of narration, and the player waits where the narration is not ready yet, as a video that buffers. An error stops the playback, and an error screen shows the message, its `file:line:col` and the stack.

### Patch Changes

- Updated dependencies [e229265]
- Updated dependencies [e229265]
- Updated dependencies [8b9355d]
- Updated dependencies [e229265]
- Updated dependencies [e229265]
  - @beff/aula@0.1.0
