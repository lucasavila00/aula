# Development

This page is for people and agents that change aula itself. Read [AGENTS.md](../../AGENTS.md) for the rules of this repository.

## Setup

Install Rust with [rustup](https://rustup.rs). `rust-toolchain.toml` adds the `wasm32-unknown-unknown` target. Then:

```bash
corepack enable
pnpm install
```

`pnpm install` builds the engine and renderer components and the Beff validators (`generated/`, ignored by Git). Only `pnpm install` and `pnpm build:engine` build the components. After a change to a crate or a WIT file, run `pnpm build:engine`. Chapter and kit edits need no compile step.

## Lock files

The lock files set the version of each dependency. Git keeps them all:

- `Cargo.lock`: the Rust workspace.
- `pnpm-lock.yaml`: the JS workspace.
- `uv.lock`: each Python project, `crates/aula-g2p/tools/` (the export scripts of the G2P data) and `packages/aula-cli-src/manim/` (the Manim parity test).

Each install and build in CI and in the scripts uses the lock file as it is: `cargo … --locked`, `pnpm install --frozen-lockfile`, `uv sync --frozen` and `uv run --frozen`. A lock file that does not agree with its manifest makes the command fail. Only the CI step that installs the packed npm packages has no lock file: it installs them as a user does. To change a dependency, change the manifest, run `cargo update -p <crate>`, `pnpm install` or `uv lock`, and commit the lock file. The GitHub Actions are pinned to a commit SHA, with the version in a comment.

## Layout

| Folder | Contents |
| --- | --- |
| `packages/aula` | `@beff/aula` (published): the TypeScript layer over the generated engine component. |
| `packages/aula-cli-src` | `aula-cli-src` (private): the sources of the `aula` command and their development dependencies. The CLI and its commands, media, the renderer, the locks and the web server (`src/`), the built web app (`web/app/`), and the bundle script (`scripts/bundle.ts`). |
| `packages/aula-cli` | `@beff/aula-cli` (published): only the built bundle of `aula-cli-src` and its files (`dist/`, ignored by Git), the README and the dependencies of the bundle. |
| `packages/aula-narration` | `@beff/aula-narration` (private, in the CLI bundle): the narration pipeline that the CLI and the web app share. |
| `packages/aula-bundle` | `@beff/aula-bundle` (private, in the CLI bundle): the bundler of projects that `aula bundle` and the web app share, and the project zip in both directions (`./zip`: the package files of a project, the zip bytes, and the files of a zip). |
| `packages/aula-project` | `@beff/aula-project` (private, in the CLI bundle): the project operations of `check`, `timeline`, `script` and `preview`. Refer to [Packages](#packages). |
| `packages/aula-app` | The web app, in TypeScript (private): the player, the in-browser build, the narrator and the stylesheet (Tailwind CSS). It has no entry file. See [Web app](./web.md). |
| `packages/aula-web-node` | The web app's build for `aula web` (private): its entry file and its files module. Vite builds it into `packages/aula-cli-src/web/app/`; `pnpm install` and the CLI's `pnpm build` do this. |
| `packages/aula-web-pages` | The web app's GitHub Pages build (private): its entry file, its files module (every real video of `projects/` as a project zip, a zip from a link, and a folder that you open). `pnpm --filter aula-web-pages build` builds it into `dist/`. |
| `packages/aula-method` | `@beff/aula-method` (published): the framework over the core. SKILL.md, RULES.md, REVIEW.md and the checks of `paragraph`. No core package imports it: a lint rule in `.oxlintrc.json` fails on such an import. |
| `packages/web-tests` | The Playwright tests of the web player (private). |
| `packages/tts-tests` | The tests of the narrator engine (private): `crates/aula-tts` through the `tts` export of the component. Random weights in CI (determinism, faults, golden hashes, parity with a copy of ONNX Runtime's arithmetic), and scripts that compare it with ONNX Runtime Web on the model files. |
| `packages/example-kit` | `example-kit`: an example userspace kit (private), with only the generic parts of the videos and examples. |
| `packages/dev-scripts` | The scripts and the repository-wide tests of this repository (private). |
| `projects` | The real videos (private): each folder with `index.ts` is one project. Its order prefix (`01-`) sets its place in the list of the Pages build, which ships each of them. |
| `examples` | The examples and test fixtures (private): each folder with `index.ts` is one project, and `playlist/` is a section of two projects. `skills/example-video/SKILL.md` is the example of a project skill. Refer to [Examples](./examples.md). |
| `crates/` | The Rust crates: the engine and its narrator engine, the engine component (`aula-wasm`, the WIT package `aula:engine`) and the renderer component (`aula-render`, the WIT package `aula:render`). The engine component imports eSpeak NG (`aula:espeak/espeak`), and the build plugs the eSpeak NG component into it (`packages/aula/scripts/engine-build.ts`), so the built engine imports only `host`. `.cargo/config.toml` turns on WebAssembly SIMD for both components. |

## Packages

The JS packages have four layers. Imports go down only:

- **Shells** do only I/O. The CLI parses the command line, makes the capabilities in its entry file, prints, sets the exit code, takes the locks, starts child processes and runs the server. The app has the DOM, audio and workers. A shell does not decide what a project means: it calls a core function and shows its result.
- **Core** has all the logic. Each operation is a function that takes capabilities and returns data. It does not print and does not read `process`. The visual layers go engine (Rust) → `m`, the standard library in `@beff/aula` (TypeScript defaults) → kits (userspace opinions).
- **Userspace** builds on the core: the framework, the kits, the videos and the examples. The core does not know about it.
- **Tooling** is the scripts and the tests of this repository. It can import all packages. No package imports it.

| Package                               | Layer     | Role                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Can import       |
| ------------------------------------- | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `aula-cli-src`                        | shell     | The `aula` command: argv, the capabilities, printing, exit codes, locks, the renderer's child processes, the narrator and the `aula web` server.                                                                                                                                                                                                                                                                                                                                                                                                       | core             |
| `@beff/aula-cli`                      | shell     | The published bundle of `aula-cli-src`, with the private core packages inlined. No sources.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | core             |
| `aula-app`                            | shell     | The web app: the player, the page, Web Audio, the build worker (the source maps of the loaded bundles), the narrator worker and its port in the build worker.                                                                                                                                                                                                                                                                                                                                                                                                                         | core             |
| `aula-web-node`, `aula-web-pages`     | shell     | The two builds of `aula-app`: an entry file and a files module each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | core, `aula-app` |
| `@beff/aula`                          | core      | The authoring API (`.`) with the standard library (`m`: the Manim API, the chapter card and the theme), the engine binding, the text views (`./text`), the run support (`./run`) and the errors (`./errors`).                                                                                                                                                                                                                                                                                                                                                     | core             |
| `@beff/aula-narration`                | core      | The narration pipeline around one model call: phonemes, batches, alignment, the join of a chapter and of a script, the WAV file, the model files and the token path of `aula tokens` (`tokens.ts`). `./tts` has aula-voice's model on aula's engine (aula-tts), for the CLI and the browser. `./node` has the parts that need Node: the download of the raw model and its weight file (`aulaVoiceWeightFile`), aula-voice in Node (`aulaVoice`) and the token path in Node (`textTokens`).                                                                                     | core             |
| `@beff/aula-bundle`                   | core      | The bundler of projects (esbuild-wasm over a tree of files), and the project modules of a tree.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | core             |
| `@beff/aula-project`                  | core      | The project operations: `check`, the timeline, the script, the plan of `preview` (targets, stills, frame windows, the picture folders and `moves.md`), the plan of `export` (its check gate and the frames of each chapter), chapter names and diagnostics. For the web app: the projects of a workspace (`loadProjects`), the stack frames of bundled code (`bundleFrames`) and the video build that narrates while it plays (`localVideos`, with its state and capability types). `./node` has the Node parts: the host, the project load and the source lines. | core             |
| `@beff/aula-method`                   | userspace | The framework: SKILL.md, RULES.md, REVIEW.md and the checks of `paragraph`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | core             |
| `example-kit`, `projects`, `examples` | userspace | A kit, the real videos and the examples.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | core, userspace  |
| `dev-scripts`, `web-tests`, `tts-tests`| tooling   | The test runner, the benchmark, the lint plugin, the boundary test, the Playwright tests and the tests of the narrator engine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | all              |

The app's builds ship `@beff/aula` and `@beff/aula-method` as entry chunks for the user's code. They do not import them.

`packages/dev-scripts/boundary.test.ts` checks this table. It reads the workspace dependencies in each `package.json` and the import lines of each source. A relative import that leaves its package counts as an import of the package where it lands. A new package needs a row in this table and in `LAYERS` of the test, or the test fails.

Only three packages are public: `@beff/aula`, `@beff/aula-method` and `@beff/aula-cli`. `@beff/aula-cli` is one esbuild bundle, so a private package costs nothing: it has no version and no install step. Split the code by role, not by what npm publishes. A public package can also be a build of private source packages, as `@beff/aula-cli` is. If `@beff/aula` becomes such a build, its public API and its type declarations stay the same for projects.

The CLI and the app call the same core functions ([#347](https://github.com/lucasavila00/aula/issues/347)). Put new logic in a core package, and keep a shell to its I/O. The narrator of the CLI is `aulaVoice` of `@beff/aula-narration/node`. The CLI (`packages/aula-cli-src/src/aula-voice.ts`) gives it the files and the download.

## The layers: engine, `m` and kits

The picture of a video has three layers:

| Layer                                                | Holds                                                                                                                                                                                                                                            | Opinions           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| Engine (Rust, `crates/`)                             | Drawing, the clock, the narration placement, the checks and the Lottie output. No card and no theme.                                                                                                                                             | None               |
| `m`, the standard library (TypeScript, `@beff/aula`) | The Manim API over the engine, and the generic parts of every video: the chapter card (`m.card`), the docked heading and the theme (`m.theme`: the sizes and the default colours). Each part of a video is a default that a project can replace. | Good defaults only |
| Kits (userspace, such as `example-kit`)              | The parts of a domain: palettes, recurring objects, extra checks.                                                                                                                                                                                | Yes                |

`m` is the standard library: the TypeScript layer over the engine. The card (`packages/aula/src/card.ts`) draws with the same API as a chapter or a kit (`Text`, `VGroup`, `FadeIn`, `Transform`). The theme is plain data (`packages/aula/src/theme.ts`). The runner (`run.ts`) gives `m.card` to a project with no `card`, and `m.theme` to a project with no `theme`.

The card needs a few hooks from the engine. Keep them few and small: the hook gives a time or keeps a list, and the logic stays in TypeScript.

| Hook            | WIT (`chapter`) | Rust (`Chapter`) | What it does                                                                                                                                                           |
| --------------- | --------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The heading cue | `heading-cue`   | `heading_cue`    | The seconds where the speech of cue 0 (the heading, or the title on the title card) starts and ends, on the frame grid.                                                |
| The chrome      | `chrome`        | `set_chrome`     | The objects of the card and the docked heading. `fadeAll`, `clear`, `canvas` and `mobjects` leave them, and the reading checks skip them. The overlap checks see them. |

The engine takes only one value of the theme: the colour of the frame (`background` of `chapter.render`), for the Lottie file. The text pass takes no theme.

The engine does not draw the card: after the `header` row, the runner (`engine.ts`, `playCard`) calls the card of the project on its own scene, with the place of the `defineChapter` call. The title card is the card alone.

The overlap check runs only on the last frame of each play, and `aula check` draws no frame inside a play. So a test of the card checks its frames: `packages/aula/src/card.test.ts` measures the gap between the number and a long heading on each frame of the dock.

## The pipeline

1. Each chapter runs on the engine component, in three passes (`crates/aula-engine/src/chapter.rs`):
   - The text pass reads the rows and calls no move: the script and the storyboard.
   - The order pass (`checkChapter`, `aula check`) calls the moves in list order, with no clock. Each animation jumps to its end, and the checks look at the picture after each play.
   - The render pass (`renderChapter`) calls each move one time on the narration clock (the narrator's clock in `preview` and `timeline`, the narration in `aula export` and in the web app). Each move takes the share of its `say` (or the seconds) that its timing gives, and its parts split that time in proportion to their Manim lengths (refer to [Chapters](./chapters.md#how-long-a-move-takes)). It records one Lottie file for each chapter, and the narration waits. `lint: true` draws no frames.

   A move runs once, on a tape. Part `i` of a move of `L` frames is recorded at `max(ceil(L × m_i / (m_1 + … + m_i)), 8)` frames, where `m` is the Manim length of each part (#398): the run time of a play, the seconds of a wait, 1 for a fade. The parts after it, and a part at the floor of 8 frames, can only make its share smaller. When the move ends, the engine splits the move and the recorder (`crates/aula-lottie/src/lottie.rs`) gives the tape frames of each part their output times: a factor of 1 or less, and the last frame of the part on its last whole frame. A part longer than its tape is an engine bug at the move. Keyframes keep these times, which are not always whole frames (velato and lottie-web play them: `velato_plays_keyframes_between_whole_frames` and `packages/web-tests/tests/players.spec.ts`). Layer in and out points round up to the next whole frame, and so does a hold keyframe when the next keyframe is after that frame. A linear keyframe between two linear segments, less than half a frame after the keyframe before it, is left out, so a property has about two keyframes for each output frame at most. The rule of #340 stays: a segment of a layer changes its path or its transform, not both. Updaters on the real clock run after the tape, on the final frames of the move (refer to [Updaters in a move](./chapters.md#updaters-in-a-move)).

   The browser plays the Lottie file with the narration and its waits (`withWaits` of `@beff/aula-narration`).
2. For `aula preview`, the renderer component draws the Lottie frames that the engine gives with velato on vello_cpu, and encodes them as PNG files, in one Node child process for each chapter (`src/render-child.ts`). For `aula export`, the same child draws each chapter at 1280 × 720 and 30 fps (`rgba`, raw pixels; the player gives the frames between the 15 fps keyframes) into `ffmpeg`, and `src/media.ts` joins the chapter videos with the narration audio. The renderer also makes the contact sheets. The `two-columns` example is the fixture of the tests of the CLI, the renderer and the web player. The end-to-end test of `export` (`src/export.test.ts`) needs `ffmpeg` and `ffprobe`. Without them it skips, but not in CI (`CI` is set): there it fails. CI gets static builds of ffmpeg, pinned by SHA-256, from the Actions cache.

The engine component loads on its first use (`packages/aula/src/load.ts`). An import of `@beff/aula` does no async work. `pnpm build:engine` makes the jco output an `instantiate` function (`instantiation: "async"`), with no top-level await. `loadEngine()` of `@beff/aula/run` compiles its core wasm files (from the file system in Node, with `fetch` in the browser) and instantiates it, one time: each caller gets the same promise. The engine's functions are synchronous, so these await `loadEngine()` first: `loadProject` and `loadProjects` (before they run project code), the CLI's `printDiagnostics`, the clock of the in-browser narrator (`portNarrator`), the scripts that call the engine directly (`spikes.ts`) and the Vitest setup file (`packages/dev-scripts/engine-setup.ts`). Before the load, each call to the engine fails with the fix. The constants of `m` (`m.UP`, `m.FRAME_WIDTH`, …) and `FPS` are values in TypeScript, and `packages/aula/src/constants.test.ts` checks that they are the engine's.

A module worker adds its `message` listener only when its imports are done. A top-level await under its imports holds the worker, and the worker loses the first request of the page ([#384](https://github.com/lucasavila00/aula/issues/384)). So no core package does async work at its import: `packages/dev-scripts/boundary.test.ts` loads each entry of each core package with Node's `require()`, which fails on a top-level await in the module graph. `packages/web-tests/tests/workers.spec.ts` starts the real narrator worker and the build worker of the Pages build and posts a message at once (null, so the `message` listener throws): each worker must give the error of its listener.

The process locks (`src/locks.ts`) are exclusive SQLite transactions on lock files, with Node's `node:sqlite`. Refer to [CLI](./cli.md#locks).

## Design notes

- Chapters use flat calls, not JSX. A chapter is a list of rows that `rows` returns. Each row is one call, and its text is a tagged template, which no formatter wraps. So ``grep -n 'say`' <chapter>.ts`` prints the script, and each finding has one line address. The text and the notes are data, and each move is a function: aula reads the text with no animation code. Animation is sequential and has state: the moves run in list order, and an object that a move makes for a later move is a `let` before the list. Node runs `.ts` files as they are, but not `.tsx` files.

## The narration

One TypeScript pipeline, `@beff/aula-narration` (`packages/aula-narration`), does the narration for the CLI and for the web app.

aula has one narrator, aula-voice (`aula-voice.ts`). Its pipeline is pure: the caller passes in the model and the phonemizer.

- `speakAulaVoice(parts, words)`: the audio and the time of each word of one cue. `words` are the words of the script cue (`ScriptCue.words`): the narrator joins them with one space and speaks the whole cue in context. It does not split text into words.
- `timeAulaVoice(parts, words)`: the word times and the length of one cue, with no audio.

The narrator speaks every cue at one speed: the model's `speed` input is always 1, inside the engine (`SPEED` of `crates/aula-tts/src/model.rs`). No API has a speed. At speed 0.9, Kokoro adds a quiet vowel at the end of a short cue, such as a heading, and aula-voice learned its speech from Kokoro (issue #527).

In Node, `aulaVoice` of `node.ts` loads the model on the first text and gives `speak` and `time` to the CLI. In the browser, the narrator worker of the web app calls `speakAulaVoice`. These modules are shared:

- `align.ts`: the phone durations of a narrator give each given word a start and an end, with no second speech model (`alignWords`). The words come from the engine (`words` of `crates/aula-engine/src/text.rs`, the one word splitter; `words` of `@beff/aula/text` for a text that is not a cue):
  1. Each source word is phonemized alone. In context, a phonemizer joins short words ("from the" is one spoken word) and changes the sounds at word edges ("the" before a vowel), so the spoken words do not match the source words one to one.
  2. The sounds of the words read alone are aligned to the spoken sounds with the fewest edits. Spaces, marks and stress marks are not sounds.
  3. Each spoken sound belongs to one source word. A word starts at its first sound and ends at its last sound.

  `alignWords` does not know a model: it uses only the phones and their durations.

- `tokens.ts` and `phonemize.ts`: the token path of `aula tokens`, with no model. misaki's British G2P (in the engine, with eSpeak NG for the words that its dictionaries do not have) gives the British English phonemes, and only the phonemes in Kokoro v1.0's token table (`vocab.ts`, in the code) stay. The phonemes are split into batches of at most 510, at a sentence, a clause or a word (`splitPhonemes`). Each batch is one model call. The module also has the pause after a batch (`pauseAfter`), the place of each token in the audio (`tokenEdges`), the cut of the silence at the edges of a batch (`trimSpan`) and the word times from the phoneme times (`timesOfWords`). These are the rules of kokoro-onnx 0.6. Kokoro is not a narrator of aula, but the narrator, [aula-voice](https://github.com/lucasavila00/aula-voice), uses the same tokens in batches of at most 250, and its training data and its gate copy these rules. A change here changes that training data.
- `script.ts`: each cue of a chapter is spoken alone. `joinChapter` gives the sample count and the start of each word of each speech to the engine's `chapterNarration`, then copies the samples to the places that it gives. `timeChapter` does the same with the clock of each cue, with no samples. `narrateScript` speaks the cues of every chapter of a script one at a time and joins each chapter. `scriptAudio` puts the waits of the drawing (`withWaits`) into the audio of each chapter, and puts the chapters one after the other: the audio of `aula export`. `wav.ts` writes it as a WAV file.
The engine's narration script (`narrationScript`) has one list of cues for each chapter: the title card has one cue for the title, and each chapter has one cue for its heading and one cue for each paragraph. Each cue has its `text` (as written), its `words` (the words that the narrator speaks, one for each written word), its `kind` (`title`, `heading` or `paragraph`), the chapter line of its row (`place`), and its silences (`leadIn` before it and `pause` after it). The title, the headings and the paragraphs have the same speed. The text of the title and of a heading ends with a period. Their words have the readings of their `pronounce` words and of the project lexicon, as the words of a paragraph have: the words of the spoken text, split with `words` of the engine. A heading has its spoken text in its chapter text (`headingSpoken`). `narrationScript(project, texts)` takes the project for the parts of its title (`titleParts`) and its lexicon. The title card and the chapter cards show the written title and headings, not the spoken text.

One engine function, `chapterNarration`, puts the cues of a chapter on its timeline: each cue is its lead-in, its speech and its pause, from sample 0. The narrator gives it the sample count and the start of each word of each speech, or of each clock (`time`): start i is the start of word i of the cue. A different number of starts is an error. A clock with no word times (the estimate) gives no starts. The engine's estimate (`estimateNarration`) gives it the sample counts of 16.7 characters a second for each cue: the build of the web app uses it as the length of a chapter that is not drawn yet (`localVideos` of `packages/aula-project/src/videos.ts`), the tests use it as a fixed clock, and the CLI does not. The narrator of the build worker (`portNarrator` of `packages/aula-app/src/narrator/port.ts`, in both builds) gives aula-voice's own clock.

The CLI has no native inference code and no ONNX Runtime. Its narrator is aula-voice on aula's engine (aula-tts, `tts` of `@beff/aula`), in the CLI process (`aulaVoice` of `@beff/aula-narration/node`; the CLI's `src/aula-voice.ts`). The model is `aulaVoiceModel` of `@beff/aula-narration/tts`, the model of the browser's worker too. Its `time` asks the engine for the token lengths only, with no sound head.

`packages/dev-scripts/same-times.test.ts` checks the word times: the CLI's narrator (the weight file made from aula-voice's release) and the browser's parts (the same engine and the same phonemizer) give the same word times and the same length, `time` gives the length and the word times of `speak`, and a snapshot keeps the word times. One text is longer than one model call. CI runs it.

`packages/dev-scripts/clock-is-speech.test.ts` checks that the clock of a cue is the clock of its speech: on each cue of each project of `examples/`, `time` and `speak` give the same number of samples and the same word starts, exactly, and the narration of each chapter on the clocks (`timeChapter`) is the narration of its joined speeches (`joinChapter`). The web app draws each chapter on the clocks before the speech, so it depends on it. CI runs it.

`pnpm test` runs them with the reproducibility test, under the heavy lock.

A narration is the narration of one chapter: its cues and their word times, in audio samples from the start of the chapter, and the length of its audio (`end-frame`). A video is a list of chapter narrations. It has a cue for the heading (or the title) and for each paragraph. It is one WIT record, `narration` (`crates/aula-wasm/wit/engine.wit`). In Rust it is `aula_engine::Narration`, and in TypeScript it is the generated type `Narration` of `@beff/aula/text`. Word i of a cue is word i of its text: a word has no character place. The estimate from the text has no word times:

```wit
record narration-word { text: string, start-frame: u32 }
record narration-cue {
  text: string,
  start-frame: u32,
  speech-start-frame: u32,
  end-frame: u32,
  words: list<narration-word>,
}
record narration {
  sample-rate: f64,
  end-frame: u32,
  cues: list<narration-cue>,
}
```

Two tests examine the determinism on one machine, and CI runs both:

- `packages/aula-cli-src/src/reproducibility.test.ts` narrates one sentence two times with aula-voice on WebAssembly, with two new narrators, and compares the samples and the word timings. The model has no noise input, so the samples are the same. `pnpm test` runs it with the narration tests, under the heavy lock.
- `crates/aula-render` draws one frame of the `two-columns` example two times, and compares the pixels.

The fonts are in `crates/aula-core/fonts/`: Nunito Sans for `Text` and JetBrains Mono for `Code`, and a fallback face, Noto Sans (`NotoSans-Fallback-*.ttf`), for the characters that those fonts do not have: the IPA letters (the symbols of Kokoro and misaki), the Greek letters and four arrows. All three have the SIL Open Font License (`OFL.txt`, `OFL-JetBrainsMono.txt`, `OFL-NotoSans.txt`). The fallback is the variable Noto Sans from `google/fonts` (`ofl/notosans`), set to weight 400 and 600 (`fontTools.varLib.instancer`), cut to U+0250–03FF, U+1D00–1DBF, U+2C71 and U+AB67 (`fontTools.subset`), with the arrows U+2192, U+2193, U+2197 and U+2198 of Noto Sans Symbols merged in (`fontTools.merge`). The text engine draws a character with the fallback when the font has no glyph for it, in the same weight, scaled to the x-height of the font. `aula check` warns for a character that no face has (`no glyph for …`).

## The web app

The app is `packages/aula-app`, in TypeScript: the player, the in-browser build, the narrator, the capability interfaces and one Tailwind CSS stylesheet. It has no entry file and does not touch the browser's globals: `startApp(window, files)` takes them from the entry file. Each build is a package with only its entry file and its platform modules. The two differ only in their files module and in the place of the weight file (`weights` of `appBuild` in `vite.ts`):

| Package                   | Files module                                                                                                                                                               | `weights` | Output                                                        |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------- |
| `packages/aula-web-node`  | `aula web`'s routes (`src/files.ts`)                                                                                                                                       | `server`  | `packages/aula-cli-src/web/app/`, which the CLI package ships |
| `packages/aula-web-pages` | the zips of the real videos of `projects/` (`src/videos.ts`, made by `bundle-videos.ts`), a zip from `?src=`, and a folder that you open, with its button (`src/files.ts`) | `site`    | `packages/aula-web-pages/dist/`                               |

The page starts the narrator worker when it opens (`src/services.ts`): aula-voice in a worker of the page, in both builds. It gives the build worker a port to it one time, and the build asks for the clock (`time`) and the speech (`speak`) of each cue on that port (`src/narrator/port.ts`). Refer to [Web app](./web.md#the-narrator).

To build the Pages build: `pnpm --filter aula-web-pages build`.

A build in the page:

aula does not define which TypeScript syntax a chapter can use. The CLI runs chapter modules with the user's Node, and the page bundles them with esbuild. Each accepts what its tool accepts, and that is intended. A user who needs other syntax, for example `enum`, runs Node with a loader of their choice. Do not report the difference as a defect.

The build runs in one build worker (`src/build/build-worker.ts`, [#393](https://github.com/lucasavila00/aula/issues/393)), not on the page's thread. The page keeps only the DOM, lottie-web's drawing and the scheduling of the sound:

1. The build worker finds the project modules of the folder, in the order of the list (`projectModules`: its `index.ts`, or the `index.ts` of each subfolder and section, refer to [The order of the videos](./web.md#the-order-of-the-videos)), and bundles them, with their kits, with esbuild-wasm (`@beff/aula-bundle`, which `aula bundle` also runs to find the packages of a project zip). It runs the bundle on the engine's WebAssembly component. The build provides `@beff/aula` and `@beff/aula-method` as entry chunks (`assets/<id>/aula.js` and `assets/<id>/aula-method.js`): the bundle imports them by URL. The build worker is an entry chunk of the same build (`assets/<id>/build-worker.js`, `vite.ts`), not a Vite worker bundle, so the bundle shares the worker's engine. The page's entry file (`assets/<id>/index.js`) gives `startApp` the URL of the build worker. `<id>` is the build's id: 8 hex digits of a hash of all the files of the build. All the entry chunks are in this folder. The other chunks and the assets have a hash in their names. Thus `index.html` is the only file with a fixed name, and a browser cannot mix an old file from its cache with the files of a new build ([#504](https://github.com/lucasavila00/aula/issues/504)). A folder, a zip and an example are each a tree of files (`FilesLike`) in the page: the folder, or a zip in memory (`zipTree` of `@beff/aula-bundle/zip`). The build worker asks the page for each file that it reads (`src/build/protocol.ts`).
2. The page starts the narrator worker, and gives it a port to the build worker (`src/narrator/start.ts`). On that port the build worker sends two requests (`src/narrator/protocol.ts`): `time` (the clock of a cue: its length and its word times, with no audio, `timeAulaVoice`) and `speak` (its speech, `speakAulaVoice`). The narrator worker answers one request at a time, with `timing` or `speech`, and posts its unhandled errors there. When the model loads, the worker runs one clock and one speech of one word, so the first request of the build does not pay the start of the code.
3. The build worker keeps one video, and one loop over its cues: from the cue at the position to the end, then from the start (`localVideos` of `packages/aula-project/src/videos.ts`). For a chapter that it did not draw in this pass, it gets the clock of each cue, makes the narration of the chapter from the clocks (`timeChapter` of `@beff/aula-narration`) and draws the chapter with `renderChapter`. Then it speaks each cue, and compares the speech with the clock of the cue: a difference is an error that stops the app. It keeps the clock and the speech of each cue by its words and its speed.
4. The build worker posts the state of the build to the page (`src/build/protocol.ts`), with only what changed: each new drawing of a chapter (its Lottie, its length and the place of each cue: `placeCues`), and each new cue sound (its samples with the waits inside it: `cueSamples`). A new drawing tells the page which cue sounds it keeps. The samples are transferred. A Lottie goes as JSON in parts, and the page parses one part in each task (`src/build/lottie-parts.ts`), so no task of the page is long. lottie-web makes the elements of a layer when the layer first shows (`progressiveLoad`).
5. The player plays the whole video as one timeline (`src/player.ts`). It shows the picture of a chapter when the chapter is drawn, and schedules a voice for each cue sound at its place. It starts when 1 second is ready after the position, and then it does not wait. A cue that is late stops the clock at its start.
6. No sound starts or stops at full level: each voice has a gain that rises from 0 when it starts and falls to 0 before it stops. The player schedules each start 0.1 seconds ahead. When an edit replaces or moves a sound that is scheduled, the old sound and the new sound cross-fade in 0.05 seconds.

Edits: `aula web` watches the folders of the files that the page read, also linked packages such as the kit. When files change, it waits for 0.1 seconds without changes, then sends a `changed` event over server-sent events (`GET /changes`). The Pages build checks the files that it read once a second. The page sends the position of the player with the `refresh` message, and the build worker bundles the projects again and runs its loop again from that position (`refresh` of `packages/aula-project/src/videos.ts`). It draws each chapter again, and asks the narrator only for the cues with new words or a new speed. The page sends the position only with an edit and with a seek: the build does not follow playback. A drawing is published again only when it differs.

The aula-voice narrator (Kokoro's British voice `bf_emma`, distilled) has its own pipeline:

- `packages/aula-narration/src/aula-voice.ts`: the pins (`AULA_VOICE_FILES`: the raw model of the release [v0.1.3](https://github.com/lucasavila00/aula-voice/releases/tag/v0.1.3) of aula-voice, by URL, size and SHA-256; `AULA_VOICE_WEIGHTS`: the size and the SHA-256 of the weight file that aula makes from it), the batches of at most 250 tokens, one model call for each batch with the pad token at both ends, and the word times. The frames of the pads are cut, except the last 200 ms of the first pad (the model starts the first sound there). The audio ends 200 ms after the end of the last sound (`TRAIL`), because the frames after it are silent (issue #531). The pause of the batch's last mark follows it. The token lengths are one token late against the audio, so each phoneme gets the frames of the token before it (aula-voice issue #70). Each source word is phonemized alone and aligned to the phonemes of the speech with the fewest edits (`timesOfWords`).
- `packages/aula-narration/src/vocab.ts`: Kokoro v1.0's token table, in the code. `packages/dev-scripts/vocab.test.ts` checks it against the pinned `tokenizer.json` in CI.
- `packages/aula-narration/src/avw.ts`: `studentWeightFile`, the engine's weight file from the raw model (`model.safetensors` and `config.json`): the tensors in the engine's order and layout, and the vowel table from `config.json`. It is a port of aula-voice's `engine_weights.py`, and it gives that script's bytes on the release's `model.onnx`. `aulaVoiceWeightFile` of `node.ts` downloads the raw files, checks them, converts them, checks the result and keeps it in the model cache. `packages/tts-tests/test/release.test.ts` (CI) checks the conversion (the same bytes two times, and the pinned SHA-256) and the engine on that file against ONNX Runtime Web on the release's `model.onnx`: the parity build gives the same bytes, and the optimized build gives the same durations, a median frame SNR of 60 dB or more and a whole SNR of 40 dB or more for each call.
- `packages/aula-app/src/narrator/aula-voice-worker.ts`: the worker. aula's engine runs the weight file (`aulaVoiceModel` of `@beff/aula-narration/tts`: `tts` of `@beff/aula`, crates/aula-tts), as in the CLI, and misaki in the engine gives the phonemes. The worker imports the URL of the weight file as `virtual:aula-voice.avw?url` (`aulaVoiceWeights` of `vite.ts`). The `weights` option of `appBuild` says where the file comes from. A page cannot fetch a GitHub release (no CORS header), so the Pages build (`site`) gets the weight file as the CLI does (`aulaVoiceWeightFile`: the raw model, checked and converted, in aula's model cache), and puts it in the site. The build of `aula web` (`server`) has no copy: the URL is `SERVER_WEIGHTS_PATH`, which the server answers from the CLI's model cache. So the CLI's npm package has no model file (CI checks the tarballs, and `packages/web-tests` checks both builds). The CLI checks the SHA-256 of its cached file.

The engine gives the length of each token without the sound head, so `time` runs no vocoder and gives the clock of `speak` (`timeAulaVoice`). The model has no noise input, so two runs give the same audio and the same word times.

The routes of `aula web` (each `GET` route also answers `HEAD`):

| Route                 | Description                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET /`               | The page: the web app.                                                                                                |
| `GET /assets/<file>`  | The files of the page. The entry chunks are in `/assets/<id>/<file>`.                                                 |
| `GET /files/<path>`   | A file of the folder of `aula web`, by its path from that folder. A path with a part that starts with `.` is refused. |
| `GET /folders/<path>` | The subfolders of a folder, as JSON.                                                                                  |
| `GET /changes`        | Server-sent events: one `changed` event each time files that the page read change.                                    |
| `GET /name`           | The name of the folder, as text.                                                                                      |
| `GET /models/aula-voice.avw` | aula-voice's weight file, from the CLI's model cache. Refer to [Web app](./web.md#the-model-file).             |

The Playwright tests in `packages/web-tests` play an example in Chromium in both builds. The tests of the Pages build put a fake narrator in place of the narrator's worker, so CI downloads no model. A fake answers `time` with the length and the word times of its speech: the clock of a fake is the clock of its speech. `pages.spec.ts` seeks into the middle of the last chapter of "From Request to Video" while the build runs, prints the time from the seek to the first sound, and fails above 3 seconds or after more than 2 speeches. The seek comes while the fake holds a speech, and after it the fake answers only 1 more speech: the cue at the new position. So the count does not depend on timing ([#519](https://github.com/lucasavila00/aula/issues/519)). The test of the time from a click on a video to its sound clicks when the build of the video before it is done: a build cannot stop in the middle of the drawing of a chapter, and that wait changes from run to run. The tests of `aula web` run the real narrator worker, with the weight file from the server (CI keeps the model cache). `smooth.spec.ts` plays a real video while its drawings and its cue sounds arrive, and fails on any long task of the page's main thread: a task that uses more than 50 ms of CPU time. A Chromium trace gives the wall time and the CPU time of each task (`packages/web-tests/main-thread.ts`). The limit is on the CPU time because a shared CI runner sometimes stops the thread during a task, and the wall time then goes over 50 ms with no change in the page's work ([#421](https://github.com/lucasavila00/aula/issues/421)). The test prints each task over 50 ms of wall time or CPU time, with its longest steps. `sound.spec.ts` records the sound of the page while it plays, pauses and jumps, with a fake narrator that speaks a smooth tone, and fails on any step in the waveform: a click. The page starts the narrator's worker when it opens. So a test that asks for no speech puts a fake in place of the worker (`packages/web-tests/idle-narrator.ts`), and no model downloads. The page also chooses and builds the first video when it opens: on a page with this fake, that build waits for ever for the clock of its first cue. That is correct. A test that clicks the first video of the list clicks the chosen video, which plays it and does not build it again. `zip.spec.ts` opens a bundle of a real video in both builds, as a person opens it: the zip with the file button, the zip dropped on the page, and on the Pages build the unzipped bundle with **Open a folder**. In each test, the sound starts and the clock moves. Playwright starts Chromium with `--autoplay-policy=no-user-gesture-required` and gives a user activation to each `page.evaluate`, so Chromium starts the sound at any time. So the test puts a fake browser in the page (`packages/web-tests/click-browser.ts`) that starts the sound only in a trusted click, as Safari does, with a fake narrator that answers at once ([#525](https://github.com/lucasavila00/aula/issues/525)).

## Errors

An error is one of two kinds:

- **A failure that goes up to the top.** The code where it happens throws it, with its message and its fix (`fault(message, fix)` of `@beff/aula/errors` throws an `AulaError`), or lets the library's own error go (a file that is not there, JSON that does not parse, a program that is not on the PATH). Nothing between that place and the one top-level handler of the process touches it: no catch, no `Either`, no new message.
- **A failure that a caller handles.** The function that finds it returns an `Either` (the type of `@beff/aula/errors`: `{ _tag: "Left"; left: E } | { _tag: "Right"; right: A }`, fp-ts's layout, with no library), or `null` when the failure needs no message, and the caller branches. For example, `check` reports the chapter errors as its findings, `render` reports a chapter that failed and draws the others, a lock that another process holds makes the heavy lock wait, and the app's build shows an error of the user's code until the next edit.

Each process has one top-level handler: the CLI entry, the render child, the `aula web` request handler and the web app. The web app's handler (`packages/aula-app/src/crash.ts`) gets the `error` and `unhandledrejection` events of the page, and the errors of the workers. The build worker has its own handler (its `error` and `unhandledrejection` events): it posts each error to the page (`kind: "error"`), with its stack at the original places of the workspace's files. The narrator worker posts a rejection that no code handles to the build worker, which throws it to its handler. An error that a worker throws, or a worker that does not load, reaches the page as the worker's `error` event. The page's listener of the worker throws it again, so it goes to the same handler. The handler stops the app: playback, the builds and the frame loop stop, and an error screen takes the place of the whole page. The screen shows the message, the `file:line:col` of the top frame (the original place when the frame is in the bundle of a project), the stack and a **Reload** button. A `void` on a promise in the app or a worker is not a swallowed error: its rejection goes to this handler. Chapter, kit and theme code is not aula code: `packages/aula/src/user-code.ts` runs it, and changes its throw into a `Left` that becomes a diagnostic at its line. A platform API that reports a failure that a caller handles only by a throw has one adapter that catches at the call: `tryLock` (SQLite's `SQLITE_BUSY`), `bundle` (esbuild's messages), the folder picker of the Pages build (a closed picker), and Web Audio's `resume()`. The rule `aula/no-catch` (`packages/dev-scripts/lint-plugin.ts`) rejects a `catch`, a `.catch(`, a `.then(onDone, onFail)` and `Promise.allSettled` in every other file. Its `files` option in `.oxlintrc.json` lists the files that may catch: a new catch needs a change to that list. Three more rules fail on a swallowed error in every file: `no-empty` (an empty `catch {}`), `typescript/no-floating-promises` and `typescript/no-misused-promises` (a promise that no code awaits or hands up, with type-aware lint), and `aula/no-swallow` (a rejection handler that does nothing: `.catch(() => undefined)`, `.catch(() => {})`, `.catch(() => null)` and the same handler as the second argument of `.then`).

## Checks

```bash
pnpm test                  # cargo test, Vitest, then the narration tests, with one summary
pnpm check                 # format, typecheck, lint, DIY, knip, then pnpm test
pnpm knip                  # unused files, exports, types and dependencies of the TypeScript packages
cargo shear                # unused dependencies of the Rust crates
pnpm aula check projects/<folder> # one project folder, with its sources; CI checks each of projects/ and examples/
pnpm test:web              # Playwright, against the videos and examples
```

Dead code fails CI:

- knip (`knip.jsonc`) reports TypeScript files, exports, types and dependencies that nothing uses. Delete them. Do not export a name that only its own file uses.
- `cargo shear` reports crate dependencies that the code does not use.
- rustc's `dead_code` lint (clippy runs with `-D warnings`) reports unused Rust items that are not `pub`. Make an item `pub` only when another crate uses it. Otherwise make it private or `pub(crate)`.

`knip.jsonc` lists only the entry points that knip cannot see, each with its reason. Add no other exceptions.

CI runs all of these on each pull request and each push to `main`, with the Playwright tests in a second job in parallel. Push and let CI run the tests. Run them locally to debug a failure.

## Benchmarks

`pnpm bench [<folder>]` (`packages/dev-scripts/bench.ts`) measures one time each, on one project folder (by default the largest example in `examples/`): `aula check`; the Lottie build of the watch path of `aula web` (the app's project load with esbuild, the script, and `renderChapter` for every chapter, in Node, with a CPU profile; it narrates the chapters first, as the app does, outside the timing); `aula preview` of chapter 1 and of one of its lines; and the narration of chapter 1 with aula-voice on WebAssembly. For `aula preview`, the table gives the wall time of each step and the CPU and WebAssembly time of the CLI (the Lottie build), and of the render children that write the PNG files (Node `--cpu-prof`). The command writes the table to `$GITHUB_STEP_SUMMARY` (or to stdout), the numbers to `.cache/bench/bench.json` and the profiles to `.cache/bench/profiles/`. The aula commands hold the heavy lock, and the narrations hold it too. The workflow `.github/workflows/bench.yml` runs `pnpm bench` on one CI machine, only by hand: `gh workflow run bench.yml [-f project=<folder>]`. It uploads the JSON file and the profiles as the `bench` artifact. It keeps no history: compare the artifacts of two runs.

## Spikes

`pnpm spikes <folder>` (`packages/dev-scripts/spikes.ts`) finds one-frame glitches that only the web player shows. It draws each chapter on the estimated narration and plays its Lottie file with lottie-web's light SVG renderer (the renderer of the web app) in Chromium, at four samples per Lottie frame, as a 60 Hz display does. A sample that differs from both of its neighbours while they agree with each other is a spike. The command prints each spike, writes its before, spike and after pictures to `spikes/<project>/`, and exits with 1. The stills of `aula preview` sample whole Lottie frames, so they cannot show a spike. `examples/one-frame-streak` is the fixture of [#338](https://github.com/lucasavila00/aula/issues/338).

It is slow: about 12 samples a second on a CI machine, so about 30 minutes for one project of `projects/`. CI does not run it on each push. The workflow `.github/workflows/spikes.yml` runs it only by hand: `gh workflow run spikes.yml [-f project=<folder>]`. With no folder, it runs every folder of `projects/` and `examples/`. It uploads the pictures as the `spikes` artifact when it finds a spike. Each known cause has a fast engine test that runs on each push: for #338, the test of `crates/aula-lottie` that no layer interpolates its path and its transform together.

## Manim

`packages/aula-cli-src/src/manim-parity.test.ts` compares the first batch of `m` to Manim CE 0.22.1. It renders each case in Manim and through `renderScene`. A point, a colour channel or an opacity farther than `1e-3` is a miss. A pixel channel farther than 12 is a miss. The test is off unless `AULA_MANIM_PARITY=1`. It is slow: Manim renders every still, and the install of Cairo and TeX is large. CI does not run it on each push. The workflow `.github/workflows/manim.yml` runs it only by hand: `gh workflow run manim.yml`. It makes the Python environment from `packages/aula-cli-src/manim/uv.lock` with `uv sync --frozen`. To run the test locally, make the environment the same way and set `AULA_MANIM_PYTHON` to its Python.

## The documentation

Write the documentation in short, plain [Simplified Technical English](https://www.asd-ste100.org). The pages in `docs/humans/` are for the person who asks for a video and watches it: they have no code. The pages for agents (the README, the other pages in `docs/agents/`, SKILL.md, RULES.md and REVIEW.md) give what to call, its arguments, its result, its errors and their fixes, the commands and their outputs. Internals that contributors need go on this page.

## Releases

npm has three packages: `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method`. They are one fixed version group in [changesets](../../.changeset/README.md). Add a changeset (`pnpm changeset`) to each PR that changes a published package. A change to `aula-cli-src`, `@beff/aula-narration`, `@beff/aula-bundle` or `@beff/aula-project` is a change to `@beff/aula-cli`.

To release:

1. Each PR that changes a published package has a changeset (`pnpm changeset`). Write it for the user of the package, in STE100.
2. Open a PR "Version packages" off `main`. In it, run `pnpm changeset version`: it sets the new version of the three packages, writes their `CHANGELOG.md` and deletes the changesets. Read the changelog before the merge. The owner merges it.
3. The owner creates a GitHub release on the merge commit, with the tag `v<version>` (for example `v0.1.0`). When the release is published, `.github/workflows/publish.yml` runs. It publishes only for a tag that starts with `v`. It checks that npm is 11.5.1 or newer (npm trusted publishing needs it), builds and packs the three packages, then runs `npm publish` with OIDC: no npm token, and npm adds provenance. There is no dry run. If a publish is wrong, fix it, release a new version and publish again.

`@beff/aula` and `@beff/aula-cli` have `dist/licenses/`: the licenses of the third-party code and data in the engine and renderer components (eSpeak NG, misaki, spaCy and the fonts). Their license field is `MIT AND GPL-3.0-or-later`: aula's own code is MIT, and the engine includes eSpeak NG (GPL-3.0-or-later). `@beff/aula-method` has no engine, and it is `MIT`. `packages/aula/scripts/dist.ts` and `packages/aula-cli-src/scripts/bundle.ts` copy them. CI lists the files of each tarball, checks that no tarball has tests or TypeScript sources, checks the license files and fields, and runs `aula --help` from the CLI tarball in a new folder.

The one-time setup on npm is done. Only the owner can change it, with the npm account of the `@beff` scope ([#442](https://github.com/lucasavila00/aula/issues/442)):

- The three packages exist on npm (placeholder version `0.0.1`). npm adds a trusted publisher only to a package that exists.
- Each package has a trusted publisher on npmjs.com (**Settings**, **Trusted Publisher**, **GitHub Actions**): organization or user `lucasavila00`, repository `aula`, workflow filename `publish.yml`.
- Recommended: for each package, **Settings**, **Publishing access**, "Require two-factor authentication and disallow tokens". Then only the workflow, and the owner with 2FA, can publish.

After the first release (`v0.1.0`), check that each package shows version 0.1.0 and a provenance badge on npmjs.com, and that `npx @beff/aula-cli --help` runs on a clean machine. Then hide the placeholders: `npm deprecate @beff/aula@0.0.1 "placeholder"`, and the same for `@beff/aula-cli` and `@beff/aula-method`.

Later releases need only the steps at the start of this section: changesets, the "Version packages" PR and a GitHub release with the new `v*` tag.

`@beff/aula` and `@beff/aula-method` are TypeScript compiled by `tsc` (`pnpm --filter <package> build`). `@beff/aula-cli` is one bundle, with the layout of the CLI of [beff](https://github.com/lucasavila00/beff) (`beff-wasm` and `@beff/cli`): the private package `aula-cli-src` (`packages/aula-cli-src`) has the sources and the development dependencies, and the published package `@beff/aula-cli` (`packages/aula-cli`) has only the bundle, the files that it reads at run time and its run-time dependencies. The published manifest has no development dependencies and names no private package. `pnpm --filter aula-cli-src build` builds the web app, then runs `scripts/bundle.ts`, which writes `packages/aula-cli/dist/`:

- esbuild bundles `src/cli.ts` and `src/render-child.ts` into `dist/src/`, with the private packages (`@beff/aula-narration`, `@beff/aula-bundle`, `@beff/aula-project`) and the npm packages that bundle well. The lazy imports stay in their own files.
- It copies the files that the CLI reads at run time into `dist/`: the renderer's core wasm files and the web app (`web/app/`). `dist/` mirrors the package, so `src/package.ts` finds them in a checkout and in the npm package.
- The dependencies that stay out of the bundle are the dependencies of `@beff/aula-cli`: `@beff/aula` (the chapters import the same engine as the CLI) and `esbuild-wasm` (it reads its own wasm file). `aula-cli-src` has both; keep their ranges the same as in `@beff/aula-cli`. `@beff/aula-cli` has no native dependency and no install script.

In a checkout, `pnpm aula` runs the source (`src/cli.ts` of `aula-cli-src`); the npm package runs the bundle (`dist/src/cli.js`). CI packs the three packages, checks that the CLI manifest has no development dependencies and no private names, installs the tarballs in an empty folder and runs `aula check` and `aula timeline` (aula-voice, with the model that the CLI downloads on first use) on an example there. A GitHub release runs `.github/workflows/publish.yml`: it builds and packs the three packages, then publishes them to npm with OIDC.
