# @beff/aula-cli

## 0.1.0

### Minor Changes

- 2971a1b: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

- d020001: `aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

  - The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
  - The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
  - The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
  - A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
  - With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.

- d020001: The `aula` command. Each command takes the path of a project folder:

  - `check <folder> [<chapter> ...]`: every check that draws no frames.
  - `preview <folder> <out> [<chapter>[:<line>] ...]`: PNG pictures for review. For each chapter: `moves.md`, a still at the end of each move, a motion still each 0.5 seconds, and contact sheets. It prints the narration waits.
  - `export <folder> <file.mp4>`: the video as one MP4 file (H.264 and AAC, 1280 × 720, 30 fps). It runs `check` first, and an error or an open move stops it. It narrates in the same run. It needs `ffmpeg` on the `PATH`.
  - `web [<folder>] [--port N]`: the web app.
  - `bundle <folder> <file.zip>`: the project zip.
  - `script <folder>` and `timeline <folder> [<chapter> ...]`: the narration text, and each paragraph with its notes, its `say` rows and its moves.
  - `tokens`: Kokoro v1.0's token ids of texts on stdin, for the training data of the aula-voice narrator.

  aula keeps no narration on disk. The model files are in `~/.cache/aula/models/`. Narration and frame draws hold the heavy lock (`~/.cache/aula/heavy.lock`), so one heavy job runs on the machine at a time. Command output has no times, so two runs print the same text. A closed output pipe (`aula preview … | head -1`) does not stop a command.

- cc50ab9: The CLI has no native inference code. `onnxruntime-node` is no longer a dependency of `@beff/aula-cli`, so the install has no install script and does not download the 245 MB NuGet package of CUDA providers on Linux x86-64. The install is approximately 290 MB smaller on each platform.

  - The CLI's narrator depends on the machine. On Apple Silicon, it is Kokoro v1.0 (`bf_emma`) on MLX, as before. On other machines (Linux, Intel Macs, Windows), it is tiny-voca (`M2`) on the WebAssembly build of ONNX Runtime Web, which is in the CLI bundle. tiny-voca needs no Python and downloads approximately 29 MB on first use. Kokoro on the CPU is removed.
  - On Apple Silicon, Kokoro's clock (`time`, for `preview`, `timeline` and the `aula web` server) runs on MLX: the model stops after its duration predictor. The duration predictor file (56 MB, `~/.cache/aula/models/kokoro-v1.0-durations/`) is no longer used, and you can delete that folder. The Kokoro ONNX model in `~/.cache/aula/models/kokoro-v1.0-timestamped/` is also no longer used by the CLI: only its tokenizer and voice are read.
  - The web app's narrator of the `aula web` server is now "The narrator of this computer": Kokoro on Apple Silicon, else tiny-voca. The page narrates the cues of that narrator again one time, because its speech has a new key.
  - tiny-voca in the CLI and in the browser run the same model call, so they give the same word times.

- dde4fb5: aula has one narrator now: tiny-voca, on every machine. Kokoro is removed: Kokoro on MLX (the CLI on Apple Silicon, with uv and Python) and Kokoro on WebGPU (the web app). The web app has no narrator setting: `aula web` speaks with the narrator of the server, and the GitHub Pages build speaks with tiny-voca in the browser. The narration needs only Node. `aula tokens` stays, with the same output.
- aff4515: `aula bundle <folder> <file.zip>` writes the project zip: the project folder at the root of the zip, and `node_modules/<name>/` for each package that the project imports, such as its kit. The web app opens the zip as it opens a folder. Send the zip when the receiver must edit the video. `bundle` stops when the project imports a file that is outside its folder and in no package.
- 0a4e2ce: The tiny-voca narrator runs on aula's own engine (aula-tts), in the CLI and in the web app. ONNX Runtime is gone:

  - The CLI bundle has no ONNX Runtime Web and no copy of its 15 MB WebAssembly file.
  - The web app does not download ONNX Runtime's WebAssembly file (15 MB, about 4 MB with gzip).
  - The model is tiny-voca's weight file (20 MB), a release of aula-voice, pinned by URL and SHA-256. The CLI downloads it on first use into `~/.cache/aula/models/tiny-voca/`. The web app's build puts it in the site.
  - The token lengths and the word times are the same as before: the same durations on all 264 model calls of the cues in `projects/`. The narrator id does not change, so the stored speech stays valid.
  - The audio is the same on every run: the noise of the model comes from a fixed seed.
  - `time` asks the engine for the token lengths only, with no vocoder, so it is faster.

- d020001: The web app builds and plays the videos in the browser. It has two builds:

  - `aula web [<folder>]` shows each subfolder that has `index.ts`, and the folder itself. It reloads when a file changes, also a linked kit, and keeps the playback position. It also serves the narration API.
  - The GitHub Pages build opens a folder on your computer, a project zip, or a zip from a link (`?src=<URL>`).

  Playback starts after a few seconds of narration, and the player waits where the narration is not ready yet, as a video that buffers. An error stops the playback, and an error screen shows the message, its `file:line:col` and the stack.

### Patch Changes

- e160634: The tiny-voca narrator in the web app no longer computes the SHA-256 of its downloads. The URLs are pinned and come over HTTPS.
- 2442096: The web app starts to load the chosen narrator when the page opens, not at the first speech. Its download runs while the page loads and builds the project, so the first word comes sooner after the click on a video. When you choose another narrator, it starts to load at the choice.
- 3481430: The tiny-voca narrator's download line shows the full total from the start: "downloading the narrator, 0 of 39 MB". Before, it started at "0 of 3 MB", and the total grew as each file's response arrived. The sizes of the three files (the model, the phonemizer tables and the ONNX Runtime WebAssembly file) are pinned, so the narrator knows the total before it downloads.
- 95b8a1a: The narration code has one narrator interface, `Narrator` of `@beff/aula-narration`: `id`, `speak`, `time` and `onStatus`. Kokoro v1.0 is one narrator with four backends (ONNX Runtime on the CPU, MLX, WebGPU and the narration API of `aula web`). The backends share the phonemizer, the batching, the pauses and the word times.

  - The CLI and the web app use the interface. The narration does not change.
  - The page keys the stored speech of a cue on its text, its speed and the narrator's `id` (the model, its revision, the voice and the backend). The speech that the page kept before this change is not used again: the page narrates each cue again one time.

- c4d1af3: The web app's status line shows the narrator's step inside the build's step, with numbers. For example: "Narrating chapter 1 of 9: downloading the narrator, 12 of 29 MB", then "Narrating chapter 1 of 9: starting the narrator, 1 of 2: ONNX Runtime and the model", then "Narrating chapter 1 of 9: cue 3 of 14". The tiny-voca narrator reads its download as a stream and counts the bytes. Before, it showed no progress, and the line stayed on "Narrating chapter 1 of 9…" during the download. Every narrator (tiny-voca, Kokoro in the browser and Kokoro on the `aula web` server) reports the same steps. A step that does not change for 30 seconds gets "(longer than usual)".
- 46d9f54: The web app has a narrator setting, **Narrator**, at the bottom of the sidebar. It lists the narrators that this browser and this build can run: Kokoro through the narration API of `aula web` (MLX or the CPU), and Kokoro on WebGPU in the browser. Each narrator shows its state: what it needs before its first speech, the step while it loads, then "Ready.".

  - The default is the first narrator that runs: the server in `aula web`, WebGPU in the Pages build. A person who does not open the setting gets the same narrator as before.
  - The page keeps the choice in the browser. A new choice narrates the video on show again with the new narrator, after the current cue. A cue that the chosen narrator spoke before is not narrated again.
  - `startApp(window, narrator, files)` is now `startApp(window, { server }, files)`. A new narrator is one entry in `NARRATORS` (`packages/aula-app/src/narrator/options.ts`).

- 6bcaca8: The web app's status line names the current step. After the narrator's download, the Pages build shows "Starting the narrator…", then "Narrating chapter N of M…" and "Drawing chapter N of M…". A step that takes longer than usual says so. Before, the status stayed on "Loading the narrator (100%)…" until the first speech was ready. The narrator worker checks for a WebGPU adapter before it downloads the model. An error shows its message and stops the playback, so the spinner does not wait for a build that stopped.
- eeeef6c: The tiny-voca narrator of the web app downloads ONNX Runtime's WebAssembly file at the same time as the model and the phonemizer tables, not after them. The download step counts all three files.
- 14c83a5: Every narrator is first class. No narrator is "the reference".

  - tiny-voca also runs in Node, on onnxruntime-node, with its own `time` and `speak` (`createTinyVoca` of `@beff/aula-narration/node`). The commands still use Kokoro with the voice `bf_emma`.
  - A test checks that every backend of one narrator gives the same word times: tiny-voca on the CPU and on WebAssembly, and Kokoro's duration predictor against the full model.
  - The web app no longer says that the pacing of a narrator can differ from `aula check`.

- 6d451c3: The web app has only the male voice (M2) of tiny-voca. If a browser kept the removed voice as its choice, the page uses the default narrator of the build.
- e8b070f: The tiny-voca narrator of the web app downloads 5.5 MB less on its first use. Its phonemizer reads a 2.5 MB file that the app ships, with only the tables, the dictionary and the letter-to-sound model. Before, it downloaded the 8 MB GGUF file of tiny-voca from Hugging Face, which also holds the weights of the speech model. The phonemes are the same.
- f71e5af: The web app has a second narrator, tiny-voca (`n4ze3m/tiny-voca`, Apache-2.0), with the American English male voice M2. It runs on WebAssembly in the browser, with no WebGPU. The Pages build uses tiny-voca by default. `aula web` uses Kokoro on its server by default. Each lists the other narrators under **Narrator** in the sidebar. Kokoro stays the clock of `aula check`.
- Updated dependencies [2971a1b]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
  - @beff/aula@0.1.0
