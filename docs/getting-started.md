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
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) and Python 3.11 or later, for the narration on the GPU. Refer to [Narration](./narration.md#requirements).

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

An entry module that lists the two projects of this page:

<!-- snippet: packages/doc-examples/entry.ts -->
```ts
// An entry module: its default export lists the projects, in order.
import firstVideo from "../example-videos/examples/first-video/index.ts";
import firstVideoDraft from "../example-videos/examples/first-video-draft/index.ts";

export default [firstVideo, firstVideoDraft];
```

Run each command from the workspace as `pnpm lonim <command>`.

## Write a first video

A video is a project: one module whose default export comes from `defineProject`. It has a title, a source article, a storyboard header and the chapters in order. Each chapter is one module, with any file name. Commands name a project by the slug of its title (`first-video-draft`) or by its index in the entry's list.

<!-- snippet: packages/example-videos/examples/first-video-draft/index.ts -->
```ts
import { defineProject } from "@beff/lonim";
import doubleTheSide from "./double-the-side.ts";

export default defineProject({
  title: "First Video (draft)",
  article: "packages/lonim/README.md",
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});
```

Write the script and the storyboard notes first, with no animation code. Each `show(note)` with no function is an open move: it has no animation yet:

<!-- snippet: packages/example-videos/examples/first-video-draft/double-the-side.ts -->
```ts
import { defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Double the side",
  metaphor: "a square tiled with unit squares.",
  rows: () => [
    paragraph(),
    say("A square with sides of one unit has an area of one."),
    show("a yellow unit square fades in, with its area under it"),

    paragraph(),
    say("Now double the length of each side."),
    show("three more unit squares grow beside it, into a square of side two"),
    say("The new square holds four unit squares, so its area is four."),
    show("the area under the square changes from one to four"),
  ],
});
```

Refer to [Chapters](./chapters.md) for each call, and to [GUIDE.md](../packages/lonim/GUIDE.md) for the rules of a good script.

## Check the script

```bash
pnpm lonim check first-video-draft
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
pnpm lonim lint first-video
pnpm lonim chapter first-video 1
```

## Build the video

```bash
pnpm lonim build first-video
```

`build` narrates, checks, lints, renders and assembles `video.mp4`. It stops at the first failure and gives the reason. Its lint step fails while a move is open. Refer to [CLI](./cli.md#build).

## Next steps

- [Chapters](./chapters.md): the chapter format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
