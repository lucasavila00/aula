# Development

This page is for people and agents that change lonim itself. Read [AGENTS.md](../AGENTS.md) for the rules of this repository.

## Setup

Install Rust with [rustup](https://rustup.rs). `rust-toolchain.toml` adds the `wasm32-unknown-unknown` target. Then:

```bash
corepack enable
pnpm install
```

`pnpm install` builds the engine component and the Beff validators (`generated/`, ignored by Git). In a checkout, the CLI builds the engine again when a crate source changes, and it builds the native tool with Cargo on its first use. Scene and kit edits need no compile step.

## Layout

| Folder | Contents |
| --- | --- |
| `packages/lonim` | `@beff/lonim` (published): the TypeScript layer over the generated engine component, and GUIDE.md. |
| `packages/lonim-cli` | `@beff/lonim-cli` (published): the CLI and its commands, media, the native tool and the web server (`src/`), the built web app (`web/app/`), and the narration script (`narration/`, a uv project). |
| `packages/lonim-render-<platform>` | `@beff/lonim-render-<platform>` (published): the prebuilt native tool, added at release. |
| `packages/lonim-app` | The web app, in TypeScript (private): the player, the in-browser build, the settings, the narrators and the stylesheet (Tailwind CSS). It has no entry file. See [Web app](./web.md). |
| `packages/lonim-web-node` | The web app's build for `lonim web` (private): its entry file and its files module. Vite builds it into `packages/lonim-cli/web/app/`; `pnpm install` and the CLI's `pnpm build` do this. |
| `packages/lonim-web-pages` | The web app's GitHub Pages build (private): its entry file and its folder files module. `pnpm --filter lonim-web-pages build` builds it into `dist/`. |
| `packages/example-kit` | An example userspace kit (private). |
| `packages/example-videos` | The example videos (private). Refer to [Examples](./examples.md). |
| `packages/web-tests` | The Playwright tests of the web player (private). |
| `packages/doc-examples` | The checks of this documentation, and the code examples that only the documentation uses (private). |
| `crates/` | The Rust engine (`lonim-core`, `lonim-engine`, `lonim-diagnostic`, `lonim-lottie`, `lonim-project`, `lonim-narrate`), the engine component (`lonim-wasm`, with its WIT package `lonim:engine`), the native tool (`lonim-render`) and the locks (`lonim-lock`). |

## The pipeline

1. `narrate.py` speaks the script with Kokoro and maps the phoneme durations to word times. Refer to [Narration](./narration.md).
2. Each chapter's scene runs in Node on the engine component, on the narration clock. The engine records one Lottie file for each chapter and reports the `W-LINT-*` checks.
3. The native tool `lonim-render` draws the Lottie frames with velato on vello_cpu, sends them to ffmpeg, and makes the stills and contact sheets.
4. The CLI assembles `video.mp4` from the chapters with the narration and the subtitles, and checks the sync.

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

All the published packages are one fixed version group in [changesets](../.changeset/README.md). Add a changeset (`pnpm changeset`) to each PR that changes a published package. A GitHub release runs `.github/workflows/publish.yml`: it builds the native tool for each platform, then publishes the packages to npm with OIDC.
