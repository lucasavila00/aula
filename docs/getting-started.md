# Getting started

## Install the packages

lonim has two packages:

- `@beff/lonim` is the engine. Chapters and kits import it.
- `@beff/lonim-cli` is the `lonim` command. It narrates, checks, renders and serves the web player.

```bash
pnpm add @beff/lonim @beff/lonim-cli
```

The CLI runs on each platform that has Node. You do not need Rust.

## Install the tools

lonim runs these tools. It does not install them:

- Node 24 or later.
- ffmpeg on the `PATH` (`brew install ffmpeg`, `apt-get install ffmpeg`).
- [uv](https://docs.astral.sh/uv/) and Python 3.11 or later, for the narration. Refer to [Narration](./narration.md).

## Configure the workspace

The `lonim` field of `package.json` makes its folder a workspace. It names the entry module that lists the videos, and the module that exports the `theme`. The CLI finds the nearest `package.json` with this field, from the working directory upward. This repository's root is an example:

<!-- snippet: package.json#lonim -->
```json
"lonim": {
  "entry": "packages/example-videos/index.ts",
  "theme": "example-kit"
}
```

| Field    | Description                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------- |
| `entry`  | The entry module. Its default export is the list of the videos (projects), in order. `lonim` imports only this module, and with it everything that it imports. |
| `theme`  | A module specifier, resolved from the workspace root. Its `theme` export styles the title card, the chapter cards and the docked heading. Refer to [Kits](./kits.md#themes). |

The entry module of this repository:

<!-- snippet: packages/example-videos/index.ts -->
```ts
// The projects of this workspace, in order: `lonim` loads this module.
import bankFundingAndSolvency from "./projects/bank-funding-and-solvency/index.ts";
import twoColumns from "./examples/two-columns/index.ts";
import twoColumnsDraft from "./examples/two-columns-draft/index.ts";
import equityFormula from "./examples/equity-formula/index.ts";

export default [bankFundingAndSolvency, twoColumns, twoColumnsDraft, equityFormula];
```

Run each command from the workspace as `pnpm lonim <command>`. lonim keeps its work files, such as the narration, in its cache folder, outside the workspace. A command that makes a result, such as a video, takes the path of the result. Refer to [CLI](./cli.md#files).

## Write a first video

A video is a project: one module whose default export comes from `defineProject`. It has a title, a source article, a storyboard header and the chapters in order. Each chapter is one module, with any file name. Commands name a project by the slug of its title (`two-columns-draft`) or by its index in the entry's list.

<!-- snippet: packages/example-videos/examples/two-columns-draft/index.ts -->
```ts
import { defineProject } from "@beff/lonim";
import aBankInTwoColumns from "./a-bank-in-two-columns.ts";

export default defineProject({
  title: "Two Columns (draft)",
  article: "packages/lonim/README.md",
  storyboard: `A tiny example project for tests: one balance sheet, a few seconds of video. Units are schematic.`,
  chapters: [aBankInTwoColumns],
});
```

Write the script and the storyboard notes first, with no animation code. Each `show(note)` with no function is an open move: it has no animation yet:

<!-- snippet: packages/example-videos/examples/two-columns-draft/a-bank-in-two-columns.ts -->
```ts
import { defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => [
    paragraph(),
    say("A bank owns loans. On the other side,"),
    show("the loans block rises on the left, matched by gold equity on the right"),
    say("it owes deposits."),
    show("a deposits block slides under the equity, which shrinks to the gap above it"),

    paragraph(),
    say("So"),
    say("equity is the gap between them."),
    show("the gold equity block pulses"),
  ],
});
```

Refer to [Chapters](./chapters.md) for each call, and to [GUIDE.md](../packages/lonim/GUIDE.md) for the rules of a good script.

## Check the script

```bash
pnpm lonim check two-columns-draft
```

`check` runs every check that draws no frames. It needs no narration: it estimates the timings from the text. An open move runs as a hold, so it is not a problem. `check` prints each problem as a diagnostic, then the number of open moves, the clock and the narration length. Refer to [Errors](./errors.md).

```bash
pnpm lonim script two-columns-draft
pnpm lonim timeline two-columns-draft
```

`script` prints the narration text, and `timeline` prints each `say` and move with its line and its second.

## Watch it as an animatic

```bash
pnpm lonim web
```

`web` prints the address of a local page. The page lists the projects. An open move holds the picture, so a draft plays as an animatic with its narration. Refer to [Web app](./web.md).

## Animate the moves

Give each `show` its move: `show(note, (s) => { … })`. Do not change the strings. Objects for the whole chapter go before `return [` in `rows`. The finished chapter of this example is in the [README](../README.md#example). Check one chapter, then look at its pictures:

```bash
pnpm lonim narrate two-columns
pnpm lonim check two-columns 01-a-bank-in-two-columns
pnpm lonim preview two-columns /tmp/preview 01-a-bank-in-two-columns
```

`narrate` speaks the script one time, so that `check` uses the real word times. `preview` draws the chapter at 5 fps into `/tmp/preview/01-a-bank-in-two-columns/`: the video, one still for each move and contact sheets. `01-a-bank-in-two-columns:21` draws only the paragraph of line 21. Refer to [CLI](./cli.md#preview).

## Render the video

```bash
pnpm lonim render two-columns out/two-columns.mp4
```

`render` narrates when necessary, checks, draws every chapter at 15 fps, and writes `out/two-columns.mp4` and the subtitles `out/two-columns.srt`. It stops on an error or an open move, and gives the fix. Refer to [CLI](./cli.md#render).

## Next steps

- [Chapters](./chapters.md): the chapter format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
