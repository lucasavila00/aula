# Development

This page is for agents that change aula itself. [AGENTS.md](../../AGENTS.md) has the rules of the repository.

## Setup

Install Rust with [rustup](https://rustup.rs). Then:

```bash
corepack enable
pnpm install
```

- `pnpm install` builds the engine and renderer components, the Beff validators and the colour palette (`generated/`).
- After a change to a crate or a WIT file, run `pnpm build:engine`. Chapter and kit edits need no build.
- Install [sccache](https://github.com/mozilla/sccache) 0.20 or later. Then all worktrees share one cache of compiled crates (`~/.cache/aula/sccache`).

## Lock files

- Git keeps `Cargo.lock`, `pnpm-lock.yaml` and each `uv.lock`.
- CI and the scripts use them frozen (`--locked`, `--frozen-lockfile`, `--frozen`). To change a dependency, change the manifest, update the lock file and commit it.
- GitHub Actions are pinned to a commit SHA.
- `node packages/dev-scripts/phonon-voices.ts` writes the Phonon voice tables from `packages/dev-scripts/phonon/files.tsv`. Do not edit the tables. To add a file: add its row to `files.tsv`, upload it to `aula-models/phonon/<sha256>/<file>` with `Cache-Control: public, max-age=31536000, immutable`, and run the script.
- `packages/aula-voice/src/tagger-files.ts` pins the files of the pt-BR and es taggers. `crates/aula-voice-g2p/tools/export_tagger.py` writes them. Upload each to `aula-models/spacy/<model>-3.8.0/<sha256>/<file>` (`pt_core_news_sm`, `es_core_news_sm`) with the same `Cache-Control`.

## Layout

| Folder      | Contents                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------- |
| `packages/` | aula's code: the published packages, the app and the tooling. Every lint and type rule applies. |
| `examples/` | Example code for users, such as `example-kit`.                                                  |
| `fixtures/` | The test fixture videos ([Fixtures](./fixtures.md)).                                            |
| `projects/` | The real videos: one root per language.                                                         |
| `crates/`   | The Rust crates.                                                                                |

`examples/`, `fixtures/` and `projects/` are video code: `tsconfig.video.json`, the `VIDEO_CODE` override of `oxlint.config.ts`, no unused-export check. The boundary test fails on JS or TS code in any other folder.

Each crate is named by its area. Its `README.md` says what it does.

## Packages

The JS packages have four layers. Imports go down only.

- **Shell:** only I/O. It makes the capabilities, prints, sets the exit code and calls a core function.
- **Core:** all the logic. Each operation takes capabilities and returns data. It holds no style rule: it gives facts and calls the hooks of `theme.ruleSet`.
- **Userspace:** builds on the core. The core does not know about it.
- **Tooling:** the scripts and tests of this repository. It can import all packages. No package imports it.

| Package                                                   | Layer     | Role                                                                                                                                                                                                       | Can import      |
| --------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| `@beff/aula-cli`                                          | shell     | The `aula` command and the `aula web` server. Its bundle inlines the private packages.                                                                                                                     | core            |
| `aula-player`                                             | shell     | The web app: the player, the page's worker pool and its tasks.                                                                                                                                             | core            |
| `aula-homepage`                                           | shell     | The homepage and the docs pages of the public website.                                                                                                                                                     | core            |
| `@beff/aula`                                              | core      | The authoring API: the Manim CE API, `m`, `AulaChapter`, `AulaVideo`, the theme, the card, the rules API and the chapter runs. `./node` has `aulaFiles`; `./vitest` is the setup module of a kit's Vitest. | core            |
| `aula-engine`                                             | core      | The TypeScript side of the engine component: `engineClient`, the run, the sampler, assets, errors, the lexicon, `mark.svg`.                                                                                | core            |
| `aula-voice`                                              | core      | The narration pipeline and the voices. `./cue-task` is the cue task.                                                                                                                                       | core            |
| `aula-music`                                              | core      | The music bed.                                                                                                                                                                                             | core            |
| `aula-video`                                              | core      | The operations on one video: `check`, `timeline`, `preview`, `export`.                                                                                                                                     | core            |
| `aula-site`                                               | core      | The site bundle, the markdown and slides views, the UI strings.                                                                                                                                            | core            |
| `aula-project`                                            | core      | Roots, series, the bundler of videos, the worker pool and the build loop.                                                                                                                                  | core            |
| `@beff/aula-method`                                       | userspace | The skills, METHOD.md, RULES.md, REVIEW.md and every style rule of `aula check`.                                                                                                                           | core            |
| `example-kit`, `projects/*`, `fixtures`                   | userspace | A kit, the real videos and the fixtures.                                                                                                                                                                   | core, userspace |
| `dev-scripts`, `web-tests`, `tts-tests`, `aula-storybook` | tooling   | Tests, benchmarks, the lint plugin and the Storybook.                                                                                                                                                      | all             |

- The core packages go up in this order, and each imports only the ones before it: `aula-engine`, `@beff/aula`, `aula-voice`, `aula-music`, `aula-video`, `aula-site`, `aula-project`.
- Import a package only by an entry of its `exports` (`.`, `./node`, `./vitest`). Only tooling imports files by path.
- A new package needs a row in this table and in `LAYERS` of `packages/dev-scripts/test/boundary.test.ts`.
- Only `@beff/aula`, `@beff/aula-method` and `@beff/aula-cli` are public. Split code by role, not by what npm publishes: the bundles inline private packages.

## The layers: engine, `m` and kits

| Layer                          | Holds                                                                                              | Opinions           |
| ------------------------------ | -------------------------------------------------------------------------------------------------- | ------------------ |
| Engine (Rust, `crates/`)       | Drawing, the clock, narration placement, the facts of the stage. No card, no theme, no style rule. | None               |
| `m` (TypeScript, `@beff/aula`) | The Manim API, the card (`m.card`), the docked heading and the theme (`m.theme`).                  | Good defaults only |
| Kits (userspace)               | Palettes, recurring objects, theme rules.                                                          | Yes                |

- The card (`packages/aula/src/card.ts`) uses the same API as a chapter. The runner calls it after the `header` item (`playCard` in `engine.ts`).
- The theme is plain data (`packages/aula/src/theme.ts`). `mergeTheme` lays a kit, a series and a video over it. `resolveVideos` (`video.ts`) makes each `ResolvedVideo`; the runner reads only resolved videos.
- The engine gives the card two hooks. Keep hooks few and small:

| Hook            | WIT           | Does                                                                            |
| --------------- | ------------- | ------------------------------------------------------------------------------- |
| The heading cue | `heading-cue` | The start and end seconds of cue 0.                                             |
| The chrome      | `chrome`      | Marks the card objects. `fadeAll`, `clear`, `canvas` and `mobjects` leave them. |

- The engine takes only these theme values: the frame colour, the font of each role, the lexicon and the two narration pauses.
- `aula check` draws no frame inside a play. To test the card, check its frames (`packages/aula/test/card.test.ts`).

## The pipeline

1. The engine runs each chapter in three passes (`crates/aula-stage/src/chapter.rs`):
   - Text pass: reads the items, calls no move. Gives the script and the storyboard.
   - Order pass (`checkChapter`): calls the moves in order, with no clock. The rule hooks read the stage after each play.
   - Render pass (`renderChapter`): calls each move once on the narration clock and records one scene.
2. The scene (`crates/aula-scene`) stores each animation once as declared segments. The sampler (`Sampler::frame`) computes each frame; the player and the export call the same function. Code that the engine cannot describe (updaters, `alwaysRedraw`, JS-driven animations) records `raw` keys.
3. `aula preview` and `aula export` draw the frames with vello_cpu in the renderer component, as tasks on the [worker pool](#the-worker-pool). `export` pipes 1280 × 720 at 60 fps into `ffmpeg`.

Gotchas:

- A change to the recorder or the sampler: run `packages/dev-scripts/test/oracle-frames.test.ts` (the full recording against the declared one) and `scene-prune.test.ts`.
- A segment of a layer changes its path or its transform, not both (`fixtures/one-frame-streak`).
- `RECORDING_BYTES` (1 GiB, `crates/aula-scene/src/record.rs`) stops a chapter that keeps too much `raw` data.
- The engine loads on first use (`packages/aula-engine/src/load.ts`): `getEngineMemoized(capabilities)` gives it, from `capabilities.assets`, and keeps it in `capabilities.runStorage`. `getG2pMemoized(capabilities)` gives the engine with the G2P data, `getTaggerMemoized(capabilities, language)` the engine with the tagger of the language, and `getSamplerMemoized(capabilities)` the sampler module. A file loads at its first use: a pt-BR video reads no file of English. Code that reads text of a language takes the engine from `textEngine`. The clock, the log and the network types are in `aula-engine/capability`, out of the index: the published types of `@beff/aula` do not name the platform types (`URL`, `Response`, `AbortSignal`). An import of a core package does no async work and has no top-level await: a module worker would lose its first message. The boundary test checks it. Only `@beff/aula` keeps the engine of a run, in `src/run-engine.ts`, and only `videoRun` sets it ([ADR 18](../adr/18-local-video-run.md)). Code that runs the code of a video opens a run: `await using run = await videoRun(capabilities)`. A test takes `await nodeEngine()` of `@beff/aula/node`. A run also takes MathJax (`TexCapability`, `src/tex.ts`): the entry gives the bare loader, `{ sync: requireTex }` in Node and `{ async: importTex }` in a browser, and `videoRun` keeps the client in `runStorage`. The first formula loads it, and a run with no formula does not.
- A value of the run (a large resource) is a plain function of the bag that keeps its value with `once(capabilities, key, make)` in `capabilities.runStorage` ([ADR 19](../adr/19-capabilities-are-io.md)). A value of a shorter lifetime is a lazy of a local `Lazy.scope()` (`packages/aula-engine/src/lazy.ts`, [ADR 17](../adr/17-lazy-scope.md)). Do not write a cache or an `init` function by hand.
- `test/export.test.ts` needs `ffmpeg` and `ffprobe`. It skips without them, but fails in CI.

## The worker pool

The CLI and the player each have one pool per process ([ADR 02](../adr/02-worker-pool.md)). The core is in `aula-project`; the transports are `src/pool-node.ts` (CLI) and `packages/aula-player/src/pool/` (browser).

- A task gives the same result on any worker and with any pool size.
- A task never waits for another task. In a worker, `run` throws `task-in-task`. The main process splits work and joins the results.
- A task with an affinity runs on its own worker, which keeps state (the player's `build` and `render` tasks).
- The CLI starts a worker only when the free memory, less 512 MB, leaves 1 GB. It waits up to 60 s for memory, then fails.
- An uncaught error in a worker fails its task and replaces the worker.

To add a task:

1. Write it in a `*-task.ts` module: `export function name(capabilities: Capabilities<…>, arg: A): Promise<R>`. It takes at most `TaskCapabilities` and a structured-clone argument. It never imports the pool or `node:child_process`.
2. Name it in the main process: `const TASK = nodeTask<typeof module.name>(url, "name")`. Add the module to the entries of `scripts/bundle.ts` and `knip.jsonc`.
3. Run it: `capabilities.pool.run(TASK, arg)`. Use `attempt` to get an `Either`.

## The narration

- `aula-voice` is the one narration glue of the CLI and the web app: the downloads, the worker tasks and the Phonon runtime calls. [Narration](./narration.md) has the behaviour. The CLI has no native inference: it runs aula-voice-tts in the engine component.
- The engine speaks a cue of aula-voice in one call (`crates/aula-engine/src/speech.rs`): the G2P, the token batches, the model, the word starts in samples and the pace. The engine splits text into words (`words` of `crates/aula-stage/src/text.rs`).
- `chapterNarration` (engine) puts the cues of a chapter on its timeline. The number of word starts must match the words.
- The engine has the one clock and the one timeline ([ADR 13](../adr/13-one-clock-and-one-timeline.md)): `Clock` of `crates/aula-stage/src/clock.rs` does every sample and frame conversion, and `videoTimeline` gives each time of a video. TypeScript adds no lengths and divides by no rate.
- A root is module-based, and a lazy part (a chapter, the thumbnail) is `() => import()` ([ADR 16](../adr/16-lazy-entries.md)): `bundleWorkspace` splits the code at each `import()`, and the page imports the entry and calls the thunk. `chapter-static-import` reads the metafile.
- The engine lays out and draws the captions ([ADR 14](../adr/14-captions-from-the-engine.md)): the blocks are `captions` of each chapter of `videoTimeline`, and `captionPicture` gives the draw commands of one block. `captionAt` (aula-engine) finds the block and the word at a second.
- The model's `speed` is always 1 (`SPEED` in `crates/aula-voice-tts/src/model.rs`).

Fonts:

- `fonts.rs` is the one font resolver (`choose`). Other code never uses a built-in face directly; the tests fail if it does.
- `packages/aula-project/test/fonts-parity.test.ts` checks `fixtures/video-fonts`, which has every kind of text.
- To update the text golden picture: `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`, then look at the PNG and commit it.

## The web app

The app is `packages/aula-player` ([Web app](./web.md)). Vite builds it into `packages/aula-cli/web/site/` (`pnpm --filter aula-player build`; `pnpm install` does it too). `siteFiles` of `packages/aula-cli/src/site.ts` makes the files of a site from the list of `site-files` of the engine (`crates/aula-site`).

- Node prebuilds the `WorkspaceBundle` with esbuild. The CLI and the page each give `@beff/aula` and `@beff/aula-method` to a `WorkspaceBundle`, from their own build; the browser never bundles code, and the build worker links the bundle to the app's `aula.js` and `aula-method.js` chunks.
- The build runs in a pool worker (affinity `build`), and the frames in another (affinity `render`). The page keeps the DOM, the frame clock and the sound.
- The sound is the clock. One audio worklet (`src/worklet.ts`) makes all the sound.
- The CLI runs chapters with the user's Node, and the page uses esbuild. aula does not define the TypeScript syntax of a chapter. Do not report the difference as a defect.

Tests (`packages/web-tests`, Playwright in Chromium, Firefox and WebKit):

- `packages/web-tests/build-sites.ts` builds the test sites before Playwright starts (`pnpm test:web`).
- Most tests use a fake narrator (`narrator-swap.ts`, `idle-narrator.ts`), so CI downloads no model.
- A test never depends on a duration: hold the fake's answers and read the page state.
- `smooth.spec.ts` fails on a main-thread task over 50 ms of CPU time.

## The mark

`packages/aula-engine/src/mark.svg` is the one source of aula's mark. The build derives every other form. To replace the logo, replace only `mark.svg`.

## Storybook

`packages/aula-storybook` shows frozen states of the app's UI. A story uses no real load, timer or network.

- `pnpm storybook` serves it at http://localhost:6006. CI runs `pnpm build-storybook`.
- To add a story, add `src/<part>/<name>.stories.tsx`. Render the part with the app's own code, imported by relative path. Never copy app code into a story. If the app paints a state with its timing, split the painting into a function and call it from both.

## Errors

An error is one of two kinds:

- **A failure that goes up to the top.** Throw it where it happens, with its fix (`fault(message, fix)` of `aula-engine`), or let the library error go. Nothing catches or wraps it on the way. Exception: `inStep(name, run)` adds `<name> failed:` and keeps the `cause`. Use `settled` for work that starts before the caller knows if it needs the result.
- **A failure that a caller handles.** Return an `Either` (of `aula-engine`), or `null` when it needs no message. The caller branches. `tryRun(task, arg)` on the worker pool gives the result of a task as an `Either<Error, R>`; a failure of the pool itself still goes up.

Each process has one top-level handler: the CLI entry, the render child, the `aula web` request handler and the web app (`packages/aula-player/src/crash.ts`). The app's handler stops the app and shows the error screen.

- `packages/aula-engine/src/user-code.ts` runs chapter, kit and theme code and turns a throw into a diagnostic.
- `parseJson(text)` (`packages/aula-engine/src/errors.ts`) is the one adapter of `JSON.parse`: `no-restricted-properties` rejects `JSON.parse` elsewhere in `packages/*/src`.
- `aula/no-catch` (`packages/dev-scripts/lint-plugin.ts`) rejects `catch`, `.catch(`, `.then(ok, fail)` and `Promise.allSettled`. Its `files` option in `oxlint.config.ts` lists the files that may catch; an entry `<file>#<function>` allows a catch only in that function. The rule reports an `oxlint-disable` of `aula/no-catch` or `aula/no-swallow`.
- `aula/no-own-error-check` keeps `instanceof` checks of `Problems`, `StaleBundleError` and `PoolFailure` in its `files` option, the top-level handler files.
- `aula/keep-cause` rejects a `new Error(…)` in a catch clause or a rejection handler without `{ cause }`.
- `no-empty`, `typescript/no-floating-promises`, `typescript/no-misused-promises` and `aula/no-swallow` fail on a swallowed error.

## Checks

Each check runs at the lowest level that can see what it checks ([ADR 05](../adr/05-test-pyramid.md)).

```bash
pnpm test             # cargo test, Vitest, narration tests
pnpm check:static     # CI's lint job (also the pre-push hook)
pnpm check            # check:static, then test
pnpm test:web         # Playwright
pnpm golden:update    # the golden frames, after an intended frame change
```

- Tests download pinned files (voice weights, Phonon files, music stems) with the product's code into `~/.cache/aula/assets/` (or `AULA_CACHE`). Playwright never downloads from the internet: the test sites use `aula site --copy-assets`.
- Dead code fails CI: knip, `cargo shear` and rustc's `dead_code`. Delete it. Make a Rust item `pub` only when another crate uses it. `knip.jsonc` lists only the entries that knip cannot see.
- Each CI job has `timeout-minutes`. A `ci.yml` job takes 10 minutes or less, setup included. Make a slow test faster; do not raise the limit.
- No automatic retries. Fix a flaky test.

### Golden frames

`packages/aula-cli/test/fixtures/golden-frames/frames.json` lists the golden frames (427×240 PNG files of the fixtures).

- `packages/aula-cli/test/golden-frames.test.ts` compares the export's frames exactly.
- `packages/web-tests/tests/golden.spec.ts` compares the player's canvas with each browser's baseline exactly, and with the export within a small tolerance.
- A failure writes the actual picture, the expected one and a diff. CI keeps them as artifacts (`golden-frames-export`, `web-results-<browser>-<shard>`). Look at them before you update.

To update, after an intended change: push the branch, then run `pnpm golden:update`. It draws the export's frames, runs `.github/workflows/golden.yml` on the branch and copies the browser baselines. Never make the baselines with your own browsers. The label `golden frames` on a PR also runs the workflow; then run `pnpm golden:update --run <id>`. Look at each changed picture, commit and push. To add a frame, add it to `frames.json` and run `pnpm golden:update`.

`packages/aula-cli/test/m-gallery.test.ts` compares one still of each chapter of `fixtures/m-gallery` (each area of `m`) exactly with `fixtures/m-gallery/stills/<chapter>.png`. After an intended change, run `pnpm aula preview <out> --video m-gallery --no-guides` in `fixtures/`, copy `<out>/<chapter>/stills/L*.png` to `stills/<chapter>.png`, look at each changed picture and commit it.

### The pre-push hook

`pnpm install` sets `core.hooksPath` to `.githooks`, also when another tool set it. The hook runs `pnpm check:static` (`packages/dev-scripts/check-static.ts`). It skips the types, the lint and knip when the engine components are missing.

## Benchmarks

| Command                             | Measures                                                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm bench [<folder>]`             | `aula check`, the scene build, `aula preview` and the narration of one video. CI: `gh workflow run bench.yml [-f video=<folder>]`.                                                               |
| `pnpm bench:fps [<folder>...]`      | Scene size and paint times at the built frame rate (`FPS`). To try another rate, change `FPS` in `crates/aula-stage/src/chapter.rs` and `packages/aula-engine/src/run.ts`, and do not commit it. |
| `cargo run --release -p aula-bench` | The native Rust engine on a fixed workload: time and allocations.                                                                                                                                |

None of them keeps a history: compare the artifacts of two runs.

### The stress bench

`pnpm bench:stress [<case>...]` (`packages/dev-scripts/stress.ts`) runs chapters at growing sizes to find traps, stack overflows and memory or time that grows too fast. The cases are in `packages/dev-scripts/stress-cases.ts`. CI runs it only by hand: `gh workflow run stress.yml [-f cases="<names>"]`.

- A case of kind (a) must grow linearly. A case of kind (b) has a limit, and above it the engine must give a clear error.
- Budgets at each point: engine memory 512 MiB above `baseline`, scene 32 MiB (`redraw`: 64 MiB), `renderChapter` 60 s.
- When a case fails, keep the case and its budget, and open an issue. Do not raise a budget.

### The allocation checks

Each allocation check is its own Cargo test target with `harness = false` in the crate that it checks, because the counter is global. Add a new one as a `[[test]]` target, never in the parallel unit tests. [ADR 01](../adr/01-allocation-policy.md) has the rules.

## Manim parity

`packages/aula-cli/test/manim-parity.test.ts` compares `m` with Manim CE. It runs only with `AULA_MANIM_PARITY=1` and `AULA_MANIM_PYTHON` set to the Python of `packages/aula-cli/manim/` (`uv sync --frozen`). CI runs it only by hand: `gh workflow run manim.yml`. These variables are for development only: do not name them in other docs.

## The documentation

- Write in [Simplified Technical English](https://www.asd-ste100.org).
- The docs for the person who asks for a video are four HTML pages of the website, in `packages/aula-homepage/docs/`: one screen each, no code. `build.ts` puts each page in `shell.html`.
- `docs/agents/` gives what to call, its arguments, its errors and the commands. Internals go on this page.
- Each crate and package has a short `README.md` that says why it exists. No lists of files or options, no numbers. A crate's README comes from its crate doc: edit the `//!` doc, then run `cargo rdme`.

## Releases

npm has three packages in one fixed version group: `@beff/aula`, `@beff/aula-cli` and `@beff/aula-method` ([changesets](../../.changeset/README.md)). Each command of the CLI stops when the three installed versions are different ([ADR 15](../adr/15-one-version-of-aula.md)). A change to a private package that the CLI bundles is a change to `@beff/aula-cli`.

1. Each PR that changes a published package has a changeset (`pnpm changeset`), for the user, in STE100.
2. Open a "Version packages" PR off `main` and run `pnpm changeset version` in it. The owner merges it.
3. The owner publishes a GitHub release with the tag `v<version>`. `.github/workflows/publish.yml` runs `pack-check.sh` and publishes with npm OIDC. There is no dry run: fix a bad release with a new version.

`packages/dev-scripts/pack-check.sh` builds, packs and checks the three tarballs: no tests or sources, the changelogs, the licenses, an install with an example kit, version skew and the types. CI's lint job runs it on each PR.
