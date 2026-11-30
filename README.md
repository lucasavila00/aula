# lonim: narrated explainer videos from scene modules

lonim makes a video from a narrated script. The pictures show the mechanisms that the narrator describes. Each video is a project: one TypeScript module that lists one scene module per section, written with the Manim CE API. Each scene holds the spoken script, the storyboard notes and the animations, in time order.

- The engine is a Rust WebAssembly component under a thin TypeScript layer (`@beff/lonim`). It runs each scene on the narration clock and records the section as Lottie.
- The `lonim` command (`@beff/lonim-cli`) narrates with Kokoro, checks and lints the scenes, draws the frames with a native tool, assembles the video with ffmpeg, and serves a web player.

This README is for agents and developers. Read [GUIDE.md](packages/lonim/GUIDE.md) before you write a scene: it has the script rules, the scene format, the kit rules, the error codes and the review rubric.

## Setup

Users install the two packages and the tools that lonim runs:

```bash
pnpm add @beff/lonim @beff/lonim-cli
```

- Node 24 or later.
- ffmpeg on the `PATH` (`brew install ffmpeg`, `apt-get install ffmpeg`).
- For narration: [uv](https://docs.astral.sh/uv/) and Python 3.11 or later. lonim does not install them. `narrate.py` checks its environment at start and stops with a clear message when something is missing. On first use, uv makes the locked environment, and the script downloads the Kokoro v1.0 model files into `.cache/lonim/models/`.

The native render tool comes prebuilt in `@beff/lonim-render-<platform>` (darwin-arm64, linux-x64, linux-arm64), an optional dependency of the CLI. No Rust toolchain is needed.

In this repository, also install Rust with [rustup](https://rustup.rs) (`rust-toolchain.toml` adds the `wasm32-unknown-unknown` target). Then:

```bash
corepack enable
pnpm install
```

`pnpm install` builds the engine component and the Beff validators (`generated/`, ignored by Git). In a checkout, the CLI builds the engine again when a crate source changes, and builds the native tool with Cargo on its first use. Scene and kit edits need no compile.

## Workspace

A workspace is a folder whose `package.json` has a `"lonim"` field. It names the entry module, the output folder and the theme module (the module whose `theme` export sets the colours and sizes of the title card, chapter card and docked heading). This repository's root is a workspace:

```json
"lonim": {
  "entry": "packages/example-videos/index.ts",
  "output": "output",
  "theme": "example-kit"
}
```

The entry module's default export lists the projects, in order. `lonim` loads only this module, and with it everything that it imports:

```ts
import bank from "./projects/bank-funding-and-solvency/index.ts";
import twoColumns from "./examples/two-columns/index.ts";

export default [bank, twoColumns];
```

Run every command in the workspace as `pnpm lonim <command>`. `pnpm lonim help` prints the full usage.

## Projects

Each video is one project: a module whose default export comes from `defineProject`. It imports everything that it uses:

```ts
import { defineProject } from "@beff/lonim";
import twoColumns from "./a-bank-in-two-columns.ts";
import aRun from "./how-a-run-feeds-itself.ts";

export default defineProject({
  title: "Bank Funding and Solvency",
  article: "docs/bank-funding-and-solvency.md",
  storyboard: "Recurring objects, symbols and colour rules …",
  readings: { "\\frac{a}{b}": "a over b" },
  sections: [twoColumns, aRun],
});
```

- `title` is the title card. Its slug (`bank-funding-and-solvency`) names the project in commands and outputs.
- `article` is the source article: it sets the topic and scope.
- `storyboard` is the storyboard header: recurring objects, symbols and colour rules.
- `readings` are the spoken forms of math (LaTeX to English), only if the script has math.
- `sections` are the scene modules, in order. File names are free. Pictures that only this project uses are ordinary imports, such as `./components.ts`.

Voice, narration and render settings are fixed defaults, the same for every video.

## Scene format

```ts
import { m, defineScene } from "@beff/lonim";
import { kit } from "example-kit";

export default defineScene(
  { heading: "A bank in two columns", metaphor: "the bank as a balance sheet" },
  (s) => {
    const sheet = kit.BalanceSheet(
      [kit.row("loans", 55, kit.ASSET), kit.row("cash", 12, kit.CASH)],
      [kit.row("deposits", 52, kit.LIAB)],
    );
    s.add(sheet);

    s.paragraph({ sources: ["notes/deposits.md"], mechanism: "a deposit grows both sides equally.", labels: ["loans", "cash", "deposits"] });
    s.say("When a customer deposits fifteen,");
    s.show("a +15 chunk travels to the bank");
    s.play(m.FadeIn(kit.note("schematic units")));
    s.say("cash grows by fifteen, and so does what the bank owes.");
    s.todo("cash and deposits both grow by 15");
  },
);
```

- `s.paragraph({ sources, mechanism, labels })` starts a paragraph. `sources` is an opaque list of strings: `lonim script` prints them, and nothing resolves or checks them. A project that wants its sources to exist checks that itself.
- `s.say(text)` is the next words of the narration. The code below a `say` starts on its first word.
- `s.todo(note)` is a move with no animation yet; `s.show(note)` is a finished move, and its animation code follows it.
- The rest is Manim CE in camelCase. Everything Manim is `m.<ManimName>`, like Vitest's `vi`: `m.Circle({ radius: 1 })`, `mob.nextTo(a, m.UP, { buff: 0.1 })`, `s.play(a, b, { runTime: 2 })`. Types are on `m` too (`m.Mobject`, `m.Point`). A scene imports only `m` and `defineScene` from `@beff/lonim`.

## Kits

A kit is a userspace package of components, a palette and a `theme`. lonim ships none: each workspace writes its own. `packages/example-kit` is an example of a userspace kit, with only what the example projects need. It exports one namespace object, `kit` (`kit.BalanceSheet`), and imports `m` from `@beff/lonim` like any user.

## Commands

A `<project>` argument is the slug of a project's title, or its index in the entry's list. `<section>` is a section name, such as `02-how-a-run-feeds-itself` (its number and the slug of its heading), or its number (0 is the title card).

```bash
lonim build <project>       # the final video: narrate, check, lint, render, assemble, verify sync
lonim validate             # every check that does not render, on all projects; CI runs it
lonim web                  # watch any video in a browser, building it while it plays
lonim check <project>       # script and storyboard rules, move spacing; prints narration length
lonim script <project>      # the narration with sources and lines
lonim storyboard <project>  # the storyboard notes with lines
lonim timeline <project> <section>     # each say and move with its line and second
lonim lint <project> [<section> ...]   # all scene code and engine checks, no frames
lonim section <project> <section> [--line N]   # lint and a 5 fps render of one section, with stills
lonim guard <project>       # the spoken text did not change (against origin/main)
lonim narrate <project>
lonim render <project> [--frames] [--draft] [<section> ...]
lonim stills <project>
lonim sheet <project>
lonim status [<project>]
lonim review-pack <project> [<section>]
lonim profile <project> [<section>]
```

`check`, `lint` and `validate` take `--json`. Every problem is a diagnostic with a stable code (`E-*` errors; `W-CHECK-*`, `W-LINT-*` and `W-GUARD-*` warnings) and a `file:line:col` address in the module that has the error. GUIDE.md lists the codes.

`build` stops at the first failure and gives the reason. `validate` prints one line per project (`<slug>: N errors, M warnings, T open todos`) and a total, and exits non-zero on any error.

`web` prints the address of a local page. The page lists every project (or only the projects that `lonim web <project> ...` names); a move still `todo` holds the picture, so a written project plays as an animatic. Each page load and each build imports the entry again, so edits show without a restart. One click builds and plays the video: the server narrates section by section and builds each section's Lottie as soon as its narration exists. The narration audio is the clock. A seek into a section not built yet makes the server build that section next.

## Outputs

All output of a project goes to `<output>/<slug>/`:

- `script.md`, `readings.json`, `narration.wav`, `narration.mp3` and `narration.meta.json` (the word timings);
- `video.mp4` and `video-draft.mp4`, with `subtitles.srt`;
- one Lottie file per section, and `sections-15fps/` and `sections-5fps/`;
- `frames/`: one still per move, named by section and scene module line (`s02-L0131.png`), and contact sheets;
- `polish/<section>/`: the output of `lonim section`;
- `review/<NN>-<section>/`: the output of `lonim review-pack`.

## Pipeline

1. `narrate.py` (Python, in `@beff/lonim-cli`, run with `uv run`) speaks the joined script with Kokoro v1.0 and the `bf_emma` voice: on the GPU with MLX on Apple Silicon, on ONNX Runtime's CPU provider elsewhere. It maps Kokoro's phoneme durations to word times.
2. Each section's scene module runs in Node on the narration clock, on the engine component. The engine records one Lottie file per section and reports the `W-LINT-*` checks.
3. The native tool `lonim-render` draws the Lottie frames with velato on vello_cpu, pipes them to ffmpeg, and makes the stills and contact sheets.
4. The CLI assembles `video.mp4` from the sections with the narration and subtitles, and checks the sync.

## Locks

`narrate`, `render` and `build` hold a lock for their project (`.cache/lonim/<slug>.lock`): a second one for the same project fails immediately. Narration and frame renders wait for the host-wide heavy lock (`~/.cache/lonim/heavy.lock`), so one heavy job runs on the machine at a time. `lonim web` holds it for one section at a time. Do not write wait loops around these commands; the locks do the waiting.

## Reproducibility

The CPU paths are the reference. Two tests check same-machine determinism, and CI runs both:

- `packages/lonim-cli/narration/tests/test_reproducibility.py` narrates one sentence twice on the CPU and compares the samples and word timings.
- `crates/lonim-render` draws one frame of `examples/two-columns` twice and compares the pixels.

Text uses the vendored Nunito Sans (`crates/lonim-core/fonts/`, SIL OFL).

## Layout

- `packages/lonim` (`@beff/lonim`, published): the TypeScript layer over the generated engine component, and GUIDE.md.
- `packages/lonim-cli` (`@beff/lonim-cli`, published): the runner, the CLI and its commands, media, the native tool and the web server (`src/`), the built web player (`web/app/`) and the narration script (`narration/`, a uv project).
- `packages/lonim-render-<platform>` (`@beff/lonim-render-<platform>`, published): the prebuilt native tool, added at release.
- `packages/lonim-app` (private): the web player of `lonim web`, in TypeScript. Vite builds it into `packages/lonim-cli/web/app/` (`pnpm install` and the CLI's `pnpm build` do this), and the CLI package ships the build.
- `packages/example-kit`, `packages/example-videos` and `packages/web-tests` (private): an example userspace kit, the example projects (`projects/bank-funding-and-solvency`, the small `examples/two-columns` examples, and the entry `index.ts`), and the Playwright tests of the web player.
- `crates/`: the Rust engine (`lonim-core`, `-engine`, `-diagnostic`, `-lottie`, `-project`, `-narrate`), the engine component (`lonim-wasm`, with its WIT package `lonim:engine`), the native tool (`lonim-render`) and the locks (`lonim-lock`).

## Development

```bash
pnpm test                  # cargo test, the narration's Python tests, then Vitest, with one summary
pnpm check                 # format, typecheck, lint, DIY, then pnpm test
pnpm lonim validate
pnpm test:web              # Playwright, against the examples
```

CI runs all of these in one job on each pull request and each push to `main`. See [AGENTS.md](AGENTS.md) for the rules of this repository.

## Releases

All published packages are one fixed version group in [changesets](.changeset/README.md). Creating a GitHub release runs `.github/workflows/publish.yml`: it builds the native tool for each platform, then publishes the packages to npm with OIDC.
