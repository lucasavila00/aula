# Development

This page is for people and agents that change lonim itself. Read [AGENTS.md](../AGENTS.md) for the rules of this repository.

## Setup

Install Rust with [rustup](https://rustup.rs). `rust-toolchain.toml` adds the `wasm32-unknown-unknown` target. Then:

```bash
corepack enable
pnpm install
```

`pnpm install` builds the engine and renderer components and the Beff validators (`generated/`, ignored by Git). In a checkout, the CLI builds a component again when one of its crate sources changes. Scene and kit edits need no compile step.

## Layout

| Folder | Contents |
| --- | --- |
| `packages/lonim` | `@beff/lonim` (published): the TypeScript layer over the generated engine component, and GUIDE.md. |
| `packages/lonim-cli` | `@beff/lonim-cli` (published): the CLI and its commands, media, the renderer, the locks and the web server (`src/`), the built web app (`web/app/`), and the narration script (`narration/`, a uv project). |
| `packages/lonim-app` | The web app, in TypeScript (private): the player, the in-browser build, the settings, the narrators and the stylesheet (Tailwind CSS). It has no entry file. See [Web app](./web.md). |
| `packages/lonim-web-node` | The web app's build for `lonim web` (private): its entry file and its files module. Vite builds it into `packages/lonim-cli/web/app/`; `pnpm install` and the CLI's `pnpm build` do this. |
| `packages/lonim-web-pages` | The web app's GitHub Pages build (private): its entry file and its folder files module. `pnpm --filter lonim-web-pages build` builds it into `dist/`. |
| `packages/example-kit` | An example userspace kit (private). |
| `packages/example-videos` | The example videos (private). Refer to [Examples](./examples.md). |
| `packages/web-tests` | The Playwright tests of the web player (private). |
| `packages/doc-examples` | The checks of this documentation, and the code examples that only the documentation uses (private). |
| `crates/` | The Rust engine (`lonim-core`, `lonim-engine`, `lonim-diagnostic`, `lonim-lottie`, `lonim-project`), the engine component (`lonim-wasm`, with its WIT package `lonim:engine`), and the renderer component (`lonim-render`, with its WIT package `lonim:render`). `.cargo/config.toml` turns on WebAssembly SIMD for both components. |

## The pipeline

1. `narrate.py` speaks the script with Kokoro and maps the phoneme durations to word times. Refer to [Narration](./narration.md).
2. Each chapter's scene runs in Node on the engine component, on the narration clock. The engine records one Lottie file for each chapter and reports the `W-LINT-*` checks.
3. The renderer component draws the Lottie frames with velato on vello_cpu, in one Node child process for each chapter (`src/render-child.ts`). Node writes the frames to `ffmpeg`. The renderer also makes the contact sheets.
4. The CLI assembles `video.mp4` from the chapters with the narration and the subtitles, and checks the sync.

The process locks (`src/locks.ts`) are exclusive SQLite transactions on lock files, with Node's `node:sqlite`. Refer to [CLI](./cli.md#locks).

## Checks

```bash
pnpm test                  # cargo test, the narration's Python tests, then Vitest, with one summary
pnpm check                 # format, typecheck, lint, DIY, then pnpm test
pnpm lonim validate
pnpm test:web              # Playwright, against the examples
```

CI runs all of these in one job on each pull request and each push to `main`. Push and let CI run the tests. Run them locally to debug a failure.

## The documentation

Each code block in the README, `docs/` and GUIDE.md, except `bash` blocks, is a copy of a checked file. A marker line before the block names the file: `<!-- snippet: <path>[#<fragment>] -->`. A fragment is a `// #region <name>` of the file, a top-level key of a JSON file, or top-level TypeScript declarations by name. `packages/doc-examples/docs.test.ts` checks the copies, the relative links, and that [Errors](./errors.md) lists every diagnostic code. To write the copies again after a code change:

```bash
node packages/doc-examples/fill.ts
```

Write the documentation in short, plain [Simplified Technical English](https://www.asd-ste100.org).

## Releases

All the published packages are one fixed version group in [changesets](../.changeset/README.md). Add a changeset (`pnpm changeset`) to each PR that changes a published package. A GitHub release runs `.github/workflows/publish.yml`: it builds the packages, then publishes them to npm with OIDC.
