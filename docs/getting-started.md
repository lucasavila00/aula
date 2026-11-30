# Getting started

## Install the packages

lonim has two packages:

- `@beff/lonim` is the engine. Scenes and kits import it.
- `@beff/lonim-cli` is the `lonim` command. It narrates, checks, renders and serves the web player.

```bash
pnpm add @beff/lonim @beff/lonim-cli
```

The native render tool comes prebuilt in `@beff/lonim-render-<platform>` (darwin-arm64, linux-x64, linux-arm64), an optional dependency of the CLI. You do not need Rust.

## Install the tools

lonim runs these tools. It does not install them:

- Node 24 or later.
- ffmpeg on the `PATH` (`brew install ffmpeg`, `apt-get install ffmpeg`).
- [uv](https://docs.astral.sh/uv/) and Python 3.11 or later, for the narration. Refer to [Narration](./narration.md).

## Configure the project

The `lonim` field of `package.json` tells the CLI where the videos are, where the output goes, and which module exports the `theme`. The CLI finds the nearest `package.json` with this field, from the working directory upward. This repository's root is an example:

<!-- snippet: package.json#lonim -->
```json
"lonim": {
  "recipes": [
    "packages/example-videos/recipes",
    "packages/example-videos/examples"
  ],
  "output": "output",
  "theme": "example-kit"
}
```

| Field     | Description                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------- |
| `recipes` | The folders that contain the videos.                                                                |
| `output`  | The output folder. Each video writes to `<output>/<slug>/`.                                         |
| `theme`   | A module specifier, resolved from the project root. Its `theme` export styles the title card, the chapter cards and the docked heading. Refer to [Kits](./kits.md#themes). |

Run each command from the project as `pnpm lonim <command>`.

## Write a first video

A video has a title, a source article, a storyboard header and a list of sections. Each section is one scene module. [lonim#12](https://github.com/lucasavila00/lonim/issues/12) makes a video one TypeScript module, `defineProject({ title, article, storyboard, readings, sections })`, with the sections in list order. Until #12 is merged, a video is a folder: `recipe.json` (`title`, `article`), `storyboard.md`, and one `NN-<section>/scene.ts` for each section.

Write the script and the storyboard notes first, with no animation code. Each `s.todo` is a move that has no animation yet:

<!-- snippet: packages/example-videos/examples/two-columns-draft/01-a-bank-in-two-columns/scene.ts -->
```ts
import { defineScene } from "@beff/lonim";
const README = "packages/lonim/README.md";

export default defineScene(
  {
    heading: "A bank in two columns",
    metaphor: "the bank as a two-column balance sheet.",
  },
  (s) => {
    s.paragraph({
      sources: [README],
      mechanism: "what a bank owns stands on the left, what it owes on the right.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("A bank owns loans. On the other side,");
    s.todo("the loans block rises on the left, matched by gold equity on the right");
    s.say("it owes deposits.");
    s.todo("a deposits block slides under the equity, which shrinks to the gap above it");

    s.paragraph({
      sources: ["recap"],
      mechanism: "equity is the difference between the columns.",
      labels: ["loans", "deposits", "equity"],
    });
    s.say("So");
    s.say("equity is the gap between them.");
    s.todo("the gold equity block pulses");
  },
);
```

Refer to [Scenes](./scenes.md) for each call, and to [GUIDE.md](../packages/lonim/GUIDE.md) for the rules of a good script.

## Check the script

```bash
pnpm lonim check two-columns-draft
```

`check` validates the script and the storyboard notes. It needs no narration: it estimates the timings from the text. It prints each problem as a diagnostic, the narration length, and the number of moves that are still `todo`. Refer to [Errors](./errors.md).

## Watch it as an animatic

```bash
pnpm lonim web
```

`web` prints the address of a local page. The page lists each video whose sections all have scenes. A `todo` move holds the picture, so a draft plays as an animatic with its narration. Refer to [Web player](./web.md).

## Animate the moves

Change each `s.todo` to `s.show`, and put its animation code below it. The finished scene of this example is in the [README](../README.md#example). Check one section with stills, without a full build:

```bash
pnpm lonim lint two-columns
pnpm lonim section two-columns 1
```

## Build the video

```bash
pnpm lonim build two-columns
```

`build` narrates, checks, lints, renders and assembles `video.mp4`. It stops at the first failure and gives the reason. It does not start while a move is still `todo`. Refer to [CLI](./cli.md#build).

## Next steps

- [Scenes](./scenes.md): the scene format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
