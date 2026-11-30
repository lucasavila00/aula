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

The `lonim` field of `package.json` makes its folder a workspace. It names the entry module that lists the projects, and the module that exports the `theme`. The CLI finds the nearest `package.json` with this field, from the working directory upward. This repository's root is an example:

<!-- snippet: package.json#lonim -->
```json
"lonim": {
  "entry": "packages/example-videos/index.ts",
  "theme": "example-kit"
}
```

| Field    | Description                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------- |
| `entry`  | The entry module. Its default export is the list of the projects, in order. `lonim` imports only this module, and with it everything that it imports. |
| `theme`  | A module specifier, resolved from the workspace root. Its `theme` export styles the title card, the chapter cards and the docked heading. Refer to [Kits](./kits.md#themes). |

An entry module that lists the two projects of this page:

<!-- snippet: packages/doc-examples/entry.ts -->
```ts
// An entry module: its default export lists the projects, in order.
import firstVideo from "../example-videos/examples/first-video/index.ts";
import firstVideoDraft from "../example-videos/examples/first-video-draft/index.ts";

export default [firstVideo, firstVideoDraft];
```

Run each command from the workspace as `pnpm lonim <command>`. lonim keeps its work files, such as the narration, in its cache folder, outside the workspace. A command that makes a result, such as a video, takes the path of the result. Refer to [CLI](./cli.md#files).

## Write a first project

A project is one module whose default export comes from `defineProject`. It makes one video. It has a title, a source article, a storyboard header and the chapters in order. Each chapter is one module, with any file name. Commands name a project by the slug of its title (`first-video-draft`).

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

`check` runs every check that draws no frames. It needs no narration: it estimates the timings from the text. An open move runs as a hold, so it is not a problem. `check` prints each problem as a diagnostic, then the number of open moves, the clock and the narration length. Refer to [CLI](./cli.md#diagnostics).

```bash
pnpm lonim script first-video-draft
pnpm lonim timeline first-video-draft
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
pnpm lonim narrate first-video
pnpm lonim check first-video 01-double-the-side
pnpm lonim preview first-video /tmp/preview 01-double-the-side
```

`narrate` speaks the script one time, so that `check` uses the real word times. `preview` draws the chapter at 5 fps into `/tmp/preview/01-double-the-side/`: the video, one still for each move and contact sheets. `01-double-the-side:22` draws only the paragraph that holds line 22. Refer to [CLI](./cli.md#preview).

## Render the video

```bash
pnpm lonim render first-video out/first-video.mp4
```

`render` narrates when necessary, checks, draws every chapter at 15 fps, and writes `out/first-video.mp4` and the subtitles `out/first-video.srt`. It stops on an error or an open move, and gives the fix. Refer to [CLI](./cli.md#render).

## Next steps

- [Chapters](./chapters.md): the chapter format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
