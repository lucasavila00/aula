# Development

This page is for people and agents that change lonim itself. Read [AGENTS.md](../AGENTS.md) for the rules of this repository.

## Setup

Install Rust with [rustup](https://rustup.rs). `rust-toolchain.toml` adds the `wasm32-unknown-unknown` target. Then:

```bash
corepack enable
pnpm install
```

`pnpm install` builds the engine and renderer components and the Beff validators (`generated/`, ignored by Git). Only `pnpm install` and `pnpm build:engine` build the components. After a change to a crate or a WIT file, run `pnpm build:engine`. Chapter and kit edits need no compile step.

## Layout

| Folder                     | Contents                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/lonim`           | `@beff/lonim` (published): the TypeScript layer over the generated engine component, and GUIDE.md.                                                                                                                                                                                                                                   |
| `packages/lonim-cli`       | `@beff/lonim-cli` (published): the CLI and its commands, media, the renderer, the locks and the web server (`src/`), the built web app (`web/app/`), and the MLX model runner of the narration (`narration/`, a uv project).                                                                                                         |
| `packages/lonim-narration` | `@beff/lonim-narration` (published): the narration pipeline that the CLI and the web app share.                                                                                                                                                                                                                                      |
| `packages/lonim-app`       | The web app, in TypeScript (private): the player, the in-browser build, the settings, the narrators and the stylesheet (Tailwind CSS). It has no entry file. See [Web app](./web.md).                                                                                                                                                |
| `packages/lonim-web-node`  | The web app's build for `lonim web` (private): its entry file and its files module. Vite builds it into `packages/lonim-cli/web/app/`; `pnpm install` and the CLI's `pnpm build` do this.                                                                                                                                            |
| `packages/lonim-web-pages` | The web app's GitHub Pages build (private): its entry file and its folder files module. `pnpm --filter lonim-web-pages build` builds it into `dist/`.                                                                                                                                                                                |
| `packages/example-kit`     | An example userspace kit (private).                                                                                                                                                                                                                                                                                                  |
| `packages/example-videos`  | The example videos (private). Refer to [Examples](./examples.md).                                                                                                                                                                                                                                                                    |
| `packages/web-tests`       | The Playwright tests of the web player (private).                                                                                                                                                                                                                                                                                    |
| `packages/doc-examples`    | The checks of this documentation, and the code examples that only the documentation uses (private).                                                                                                                                                                                                                                  |
| `crates/`                  | The Rust engine (`lonim-core`, `lonim-engine`, `lonim-diagnostic`, `lonim-lottie`, `lonim-project`), the engine component (`lonim-wasm`, with its WIT package `lonim:engine`), and the renderer component (`lonim-render`, with its WIT package `lonim:render`). `.cargo/config.toml` turns on WebAssembly SIMD for both components. |

## The pipeline

1. The CLI speaks the script with Kokoro (`@beff/lonim-narration`) and maps the phoneme durations to word times. Refer to [Narration](./narration.md).
2. Each chapter runs in Node on the engine component, on the narration clock. The engine records one Lottie file for each chapter and reports the lint checks.
3. The renderer component draws the Lottie frames with velato on vello_cpu, in one Node child process for each chapter (`src/render-child.ts`). Node writes the frames to `ffmpeg`. The renderer also makes the contact sheets. The `two-columns` example is the fixture of the tests of the CLI, the renderer and the web player.
4. The CLI assembles `video.mp4` from the chapters with the narration and the subtitles, and checks the sync.

The process locks (`src/locks.ts`) are exclusive SQLite transactions on lock files, with Node's `node:sqlite`. Refer to [CLI](./cli.md#locks).

## Design notes

- Chapters use flat calls, not JSX. A chapter is a list of rows that `rows` returns. Each line starts one `paragraph`, `say` or `show`, so `grep -n 'say("' <chapter>.ts` prints the script and each finding has one line address. The text and the notes are data, and each move is a function: lonim reads the text with no animation code. Animation is sequential and has state: the moves run in list order, and an object that a move makes for a later move is a `let` before the list. Node runs `.ts` files as they are, but not `.tsx` files.

## The narration

One TypeScript pipeline, `@beff/lonim-narration` (`packages/lonim-narration`), does the narration for the CLI, for the `POST /speak` route of `lonim web` and for the web app. Each narrator gives it only the model call: token ids, a style and a speed in, audio and the duration of each token out.

- `phonemize.ts`: eSpeak NG (the `phonemizer` package, WebAssembly) gives the British English phonemes. Only the phonemes in the model's vocabulary stay.
- `kokoro.ts`: the phonemes are split into batches of at most 510, at a sentence, a clause or a word. Each batch is one model call. Its leading and trailing silence is cut, and the pause after a sentence or a clause mark is made longer.
- `align.ts`: Kokoro's phoneme durations give each source word a start and an end, with no second speech model:
  1. Spaces in Kokoro's phoneme stream separate the spoken words.
  2. Each source word is phonemized alone, to count its spoken words. For example, "2023," gives five spoken words.
  3. The two sequences are walked in order, to give each source word a start and an end.
- `script.ts`: each cue is spoken alone. Headings use speed 0.9. The body uses speed 1.0. Each cue of the engine's script gives its silences: its lead-in (`lead_in`) and the pause after it (`pause`). The engine's estimate uses the same silences.
- `model.ts`: the pinned model files (`onnx-community/Kokoro-82M-v1.0-ONNX-timestamped`, full precision, the `bf_emma` voice).

The CLI writes the script to `<output>/<slug>/script.json`: one cue for the title, then for each chapter one cue for its heading and one cue for each paragraph. Each cue has its `text`, its `kind` (`title`, `heading` or `paragraph`) and the chapter line of its row (`place`).

The model call of the CLI (`packages/lonim-cli/src/kokoro.ts`):

- On Apple Silicon, MLX runs it on the GPU. `narration/kokoro_mlx.py` (a uv project with a lock file, `mlx-audio`, pinned weights revision) takes the phonemes and the style on stdin and gives the audio and the durations on stdout. The CLI starts it with `uv run --locked` on the first text and keeps it open.
- Elsewhere, onnxruntime-node runs it in the CLI process, on the CPU provider, with four threads. This is the reproducible reference.

On the example video (6.1 minutes of audio, Apple A18 Pro), MLX takes 65 seconds and the CPU takes 394 seconds. Refer to [#71](https://github.com/lucasavila00/lonim/issues/71). The web app's WebGPU narrator runs the same ONNX file in the browser. `narration.meta.json` records the backend.

`narration.meta.json` keeps the cues, the chapters and the word times, in audio samples. The estimate from the text has `"estimated": true`:

<!-- snippet: packages/lonim-cli/src/parsers.ts#NarrationWord,NarrationCue,NarrationChapter,NarrationMeta -->

```ts
/** One spoken word of a cue. */
export interface NarrationWord {
  text: string;
  /** Character index of the word in the cue text. */
  char: number;
  start_frame: number;
}

/** One narration cue: the title, a chapter heading or a paragraph. */
export interface NarrationCue {
  text: string;
  start_frame: number;
  speech_start_frame?: number | null;
  end_frame: number;
  words?: NarrationWord[] | null;
}

/** One chapter: its heading (the title for chapter 0) and its cues. */
export interface NarrationChapter {
  first_cue: number;
  start_frame?: number | null;
  end_frame?: number | null;
}

/** `narration.meta.json`, or its estimate from the chapters' text. */
export interface NarrationMeta {
  sample_rate: number;
  duration_seconds: number;
  cues: NarrationCue[];
  chapters: NarrationChapter[];
  estimated?: boolean;
}
```

Two tests examine the determinism on one machine, and CI runs both:

- `packages/lonim-cli/src/reproducibility.test.ts` narrates one sentence two times on the CPU, with two new sessions, and compares the samples and the word timings. `pnpm test` runs it alone, under the heavy lock.
- `crates/lonim-render` draws one frame of the `two-columns` example two times, and compares the pixels.

The font is in `crates/lonim-core/fonts/` (SIL OFL).

## The web app

The app is `packages/lonim-app`, in TypeScript: the player, the in-browser build, the settings page, the narrators, the capability interfaces and one Tailwind CSS stylesheet. It has no entry file and does not touch the browser's globals: `startApp(window, defaults, files)` takes them from the entry file. Each build is a package with only its entry file and its platform modules. The two differ only in their files module and their default settings:

| Package                    | Files module                                              | Default narrator           | Output                                                     |
| -------------------------- | --------------------------------------------------------- | -------------------------- | ---------------------------------------------------------- |
| `packages/lonim-web-node`  | `lonim web`'s routes (`src/files.ts`)                     | the server's narration API | `packages/lonim-cli/web/app/`, which the CLI package ships |
| `packages/lonim-web-pages` | a folder that you open, with its button (`src/folder.ts`) | WebGPU                     | `packages/lonim-web-pages/dist/`                           |

To build the Pages build: `pnpm --filter lonim-web-pages build`.

A build in the page:

lonim does not define which TypeScript syntax a chapter can use. The CLI runs chapter modules with the user's Node, and the page bundles them with esbuild. Each accepts what its tool accepts, and that is intended. A user who needs other syntax, for example `enum`, runs Node with a loader of their choice. Do not report the difference as a defect.

1. The page bundles the workspace's entry module and the kit with esbuild-wasm, and runs them on the engine's WebAssembly component.
2. The narrator speaks the video one chapter at a time, from the engine's narration script. The page keeps each narrated chapter in OPFS, keyed by its text.
3. When the narration of a chapter exists, the page builds its Lottie file. The player plays the whole video as one timeline, with the narration audio as the clock.

Edits: `lonim web` watches the folders of the files that the page read, also linked packages such as the kit. When files change, it waits for 0.1 seconds without changes, then sends a `changed` event with the changed paths over server-sent events (`GET /changes`). The Pages build checks the files that it read once a second. The page bundles the workspace again and goes over every chapter again, from the playback position. A chapter is replaced only when its narration or its picture differs.

The WebGPU narrator runs Kokoro (ONNX, full precision) in a Web Worker through Transformers.js, with the pipeline of `@beff/lonim-narration`.

The routes of `lonim web` (each `GET` route also answers `HEAD`):

| Route                 | Description                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /`               | The page: the web app.                                                                                            |
| `GET /assets/<file>`  | The files of the page.                                                                                            |
| `GET /files/<path>`   | A file of the workspace, by its path from the workspace root. A path with a part that starts with `.` is refused. |
| `GET /folders/<path>` | The subfolders of a workspace folder, as JSON.                                                                    |
| `GET /changes`        | Server-sent events: a `ChangeEvent` (JSON) each time files that the page read change.                             |
| `POST /speak`         | The narration API. Refer to [Web app](./web.md#the-narration-api).                                                |

The Playwright tests in `packages/web-tests` play an example in Chromium in both builds. CI has no WebGPU: the tests of the Pages build choose a narration server and answer it with a fake narrator.

## Errors

The code that finds a problem throws the error, with the message and the fix: `fault(message, fix)` of `@beff/lonim/errors` throws a `LonimError`. For example, a capability that cannot start ffmpeg throws "ffmpeg is not on the PATH" with the fix "install ffmpeg", and a file that is not valid JSON names the file (`parseJson`). Commands do not catch the error and wrap it again. Only the boundaries catch: the CLI entry, the `lonim web` request handler, the app's top level, and the engine host, where an error of a chapter or a kit becomes a diagnostic at its line. A catch also stays where it handles the error. A missing file needs no catch: check it with `exists` (the CLI) or `fileIn` (the app). To run several tasks and report each failure, use `Promise.allSettled`. The rule `lonim/no-catch` (`scripts/lint-plugin.ts`) rejects every `catch` and `.catch(`. Each boundary and handler has an `oxlint-disable-next-line lonim/no-catch -- <why>` comment.

## Checks

```bash
pnpm test                  # cargo test, Vitest, then the narration's reproducibility test, with one summary
pnpm check                 # format, typecheck, lint, DIY, then pnpm test
pnpm lonim validate
pnpm test:web              # Playwright, against the examples
```

CI runs all of these in one job on each pull request and each push to `main`. Push and let CI run the tests. Run them locally to debug a failure.

## The documentation

Each code block in the README, `docs/` and GUIDE.md, except `bash` blocks, is a copy of a checked file. A marker line before the block names the file: `<!-- snippet: <path>[#<fragment>] -->`. A fragment is a `// #region <name>` of the file, a top-level key of a JSON file, or top-level TypeScript declarations by name. `packages/doc-examples/docs.test.ts` checks the copies and the relative links. `packages/doc-examples` also holds the code examples that only the documentation uses. To write the copies again after a code change:

```bash
node packages/doc-examples/fill.ts
```

Write the documentation in short, plain [Simplified Technical English](https://www.asd-ste100.org). The user pages (the README, the other pages in `docs/` and GUIDE.md) give what to call, its arguments, its result, its errors and their fixes, the commands and their outputs. Internals that contributors need go on this page.

## Releases

All the published packages are one fixed version group in [changesets](../.changeset/README.md). Add a changeset (`pnpm changeset`) to each PR that changes a published package. A GitHub release runs `.github/workflows/publish.yml`: it builds the packages, then publishes them to npm with OIDC.
