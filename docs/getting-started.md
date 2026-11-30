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

The `lonim` field of `package.json` makes its folder a workspace. It names the entry module that lists the videos, the output folder, and the module that exports the `theme`. The CLI finds the nearest `package.json` with this field, from the working directory upward. This repository's root is an example:

<!-- snippet: package.json#lonim -->
```json
"lonim": {
  "entry": "packages/example-videos/index.ts",
  "output": "output",
  "theme": "example-kit"
}
```

| Field    | Description                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------- |
| `entry`  | The entry module. Its default export is the list of the videos (projects), in order. `lonim` imports only this module, and with it everything that it imports. |
| `output` | The output folder. Each video writes to `<output>/<slug>/`.                                         |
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

Run each command from the workspace as `pnpm lonim <command>`.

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
import { defineChapter, say, show } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => [
    kit.paragraph({
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    }),
    say("A bank owns loans. On the other side,"),
    show("the loans block rises on the left, matched by gold equity on the right"),
    say("it owes deposits."),
    show("a deposits block slides under the equity, which shrinks to the gap above it"),

    kit.paragraph({
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    }),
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

`check` validates the script and the storyboard notes. It needs no narration: it estimates the timings from the text. It prints each problem as a diagnostic, the narration length, and the number of open moves. Refer to [Errors](./errors.md).

## Watch it as an animatic

```bash
pnpm lonim web
```

`web` prints the address of a local page. The page lists the projects. An open move holds the picture, so a draft plays as an animatic with its narration. Refer to [Web app](./web.md).

## Animate the moves

Give each `show` its move: `show(note, (s) => { … })`. Do not change the strings. Objects for the whole chapter go before `return [` in `rows`. The finished chapter of this example is in the [README](../README.md#example). Check one chapter with stills, without a full build:

```bash
pnpm lonim lint two-columns
pnpm lonim chapter two-columns 1
```

## Build the video

```bash
pnpm lonim build two-columns
```

`build` narrates, checks, lints, renders and assembles `video.mp4`. It stops at the first failure and gives the reason. Its lint step fails while a move is open. Refer to [CLI](./cli.md#build).

## Next steps

- [Chapters](./chapters.md): the chapter format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
