# Getting started

This page is for the agent that makes a video. The person asks for the video and watches it in `aula web`. The agent makes the video folder, writes the chapters, checks them and gives the person the `aula web` address.

## Install the packages

aula has three packages:

- `@beff/aula` is the engine. Chapters and kits import it.
- `@beff/aula-cli` is the `aula` command. It checks, writes review pictures, serves the web player (which narrates in the browser).
- `@beff/aula-method` is the production method: the skills `aula-video-research`, `aula-video-new`, `aula-video-edit` and `aula-video-polish` (with their shared steps in `METHOD.md`), the rules, the review rubric and the ``paragraph`mechanism`({ sources })`` checks.

```bash
pnpm add @beff/aula @beff/aula-cli @beff/aula-method
pnpm add -D typescript @types/node
```

TypeScript checks the names of `m` in the chapters. Put a `tsconfig.json` next to `package.json`:

```json
{ "compilerOptions": { "module": "nodenext", "target": "es2024", "strict": true, "noEmit": true, "allowImportingTsExtensions": true, "types": ["node"] } }
```

To find the sources for a video, follow the skill [`aula-video-research`](../../packages/aula-method/skills/aula-video-research/SKILL.md). To make a video, follow the skill [`aula-video-new`](../../packages/aula-method/skills/aula-video-new/SKILL.md). To change a video, follow the skill [`aula-video-edit`](../../packages/aula-method/skills/aula-video-edit/SKILL.md). To polish or continue a video, follow the skill [`aula-video-polish`](../../packages/aula-method/skills/aula-video-polish/SKILL.md). This page gives the setup and the first commands.

The CLI runs on each platform that has Node. You do not need Rust.

## Install the tools

aula runs these tools. It does not install them:

- Node 24 or later.
- Nothing more for the narration: aula-voice runs on WebAssembly, in Node. Refer to [Narration](./narration.md#requirements).
- [ffmpeg](https://ffmpeg.org), only for `aula export`.

## Lay out the videos

A video is a folder with `index.ts`. The root of a command is its folder argument, and nothing else: the folder of a video, or of a series of videos (`AulaSeries`). Pass `.` for the current folder. No file lists the videos, and `package.json` has no aula configuration. A simple layout keeps the video folders next to `package.json`:

```text
package.json                    the dependencies: aula and the kit
tsconfig.json
first-video/
  index.ts                      the video module: AulaVideo
  double-the-side.ts            one chapter module
first-video-draft/
  index.ts
  double-the-side.ts
```

Run each command as `pnpm aula <command> <folder>`, such as `pnpm aula check first-video` or `pnpm aula check .` from inside the video folder. In this repository, the folder [`examples`](../../examples) has this layout: run the commands of this page from the repository root, with `examples/` before the folder name (`pnpm aula check examples/first-video`, `pnpm aula web examples`). A command that makes a result, such as a video, takes the path of the result. Refer to [CLI](./cli.md#files).

## Make a first video

A video is one folder. The default export of its `index.ts` is an `AulaVideo`: an `id` (the name of the video in its URL and in the commands: lowercase letters, digits and `-`), a title, the music (`{ seed }` for aula's music bed, or `false` for none: refer to [Narration](./narration.md#the-music-bed)), a theme (optional), a storyboard header, a lexicon (optional: the words with one reading in all of the video, refer to [Narration](./narration.md#the-video-lexicon)) and the chapters in order. The folder also has the chapter modules (one module for each chapter, with any file name) and the other files of the video, such as its notes and pictures.

```ts
import { AulaVideo, say } from "@beff/aula";
import { theme } from "example-kit";
import doubleTheSide from "./double-the-side.ts";

export default AulaVideo({
  id: "first-video-draft",
  title: say`First Video (draft)`,
  music: { seed: "first-video" },
  theme,
  storyboard: `The script and the storyboard notes of the first example, with no animation code.`,
  chapters: [doubleTheSide],
});
```

The `theme` is the house style of the video: the title card, the chapter cards, the docked heading, the fonts, the narrator and the lexicon. A video imports its part from its kit. A field that no part gives has the value of the default theme, `m.theme`. Refer to [Kits](./kits.md#themes).

A video imports only the files of its own folder and packages (aula, its kit, other npm packages). Put the parts that two videos use in a kit.

Write the script and the storyboard notes first, with no animation code. Each ``` show`note``25%` ``` with no function is an open move: it has no animation yet. The `` `25%` `` after the note is the timing of the move: a quarter of its `say`. Each `show` has a timing. The `camera` of the chapter is how the picture moves while the chapter plays ([Camera modes](./chapters.md#camera-modes)):

```ts
import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  rows: () => [
    paragraph(),
    say`A square with sides of one unit has an area of one.`,
    show`a yellow unit square fades in, with its area under it``25%`,

    paragraph(),
    say`Now double the length of each side.`,
    show`three more unit squares grow beside it, into a square of side two``25%`,
    say`The new square holds four unit squares, so its area is four.`,
    show`the area under the square changes from one to four``25%`,
  ],
});
```

Refer to [Chapters](./chapters.md) for each call, and to [RULES.md](../../packages/aula-method/RULES.md) for the rules of a good script.

## Check the script

```bash
pnpm aula check first-video-draft
```

`check` is the gate: it runs every check that draws no frames, and times the moves on the narrator's clock. An open move runs as a hold, so it is not a problem. `check` prints each problem as a diagnostic, then the number of open moves. The first run that times a video downloads the model (aula-voice, about 34 MB). Refer to [CLI](./cli.md#check).

```bash
pnpm aula timeline first-video-draft
```

`timeline` is the view of the agent: it prints the video as text, each paragraph with its notes, and each `say` and move with its line and its second, with each finding of `check` under its row. It uses the same clock as `check`, and plays no sound. Refer to [CLI](./cli.md#timeline).

## Play it in the web player

```bash
pnpm aula web first-video-draft
```

`web` is for the person only: it prints the address of a local page, where the person reads and listens to the script. Give the person this address, not `timeline` output. Do not use `web` to check the work: read `timeline`. Pass the folder of a video or of a series (`.` from inside it): that path is the root. For a set of videos, add an `index.ts` with `AulaSeries({ id, title, videos })` that imports each video: the page lists the videos in the order of `videos` and numbers them. Refer to [API](./api.md#a-series-aulaseries). An open move holds the picture. Refer to [The order of the videos](./web.md#the-order-of-the-videos).

## Animate the moves

Give each `show` its move: ``` show`note``25%`((s) => { … }) ```. A move takes the share of its `say` that its timing gives, and its plays split that time in proportion to their Manim run times (refer to [Chapters](./chapters.md#how-long-a-move-takes)). Do not change the texts. Objects for the whole chapter go before `return [` in `rows`. The finished chapter of this example is in the [README](../../README.md#a-chapter). Check the types and one chapter, then run `aula preview` and open each of its contact sheets (`stills/sheet-*.png`, `motion/sheet-*.png`) with your image tool (refer to [CLI](./cli.md#preview)). `tsc` finds a name that `m` does not have; `check` gives only `… is not a function`.

```bash
pnpm exec tsc --noEmit
pnpm aula check first-video double-the-side
pnpm aula preview first-video /tmp/preview double-the-side
```

`preview` runs the order pass of `check` first, and stops on an error. It writes only PNG pictures of the chapter into `/tmp/preview/double-the-side/`: one still for each move, one frame each 0.5 seconds, and contact sheets. `double-the-side:22` draws only the paragraph that holds line 22. Refer to [CLI](./cli.md#preview).

## Give the video to the person

Start `pnpm aula web first-video` and give the person its address. The person watches the video there and asks for changes. When the person likes the video, the work is done.

To send the video, export it as one MP4 file, after the person approved it in `aula web`. `export` is only for sharing: it is not a check. To check the work, use `aula timeline`, `aula check` and `aula preview`; the person watches in `aula web` (refer to [CLI](./cli.md#what-to-use-for-each-check)). The MP4 file plays in browsers, chat apps and video players:

```bash
pnpm aula export first-video out/first-video.mp4
```

`export` runs `check` first and stops on an error or an open move. It narrates the video in its run. Refer to [CLI](./cli.md#export).

To host the videos, make a website of the folder of a video or of a series: `pnpm aula site first-video site-out`. It writes the videos with their packages, and the web app that plays them, as plain files for any static host. Refer to [CLI](./cli.md#site).

## A project skill

A repository can have its own short skill. It names the skill that it wraps (`aula-video-new`, `aula-video-edit`, `aula-video-polish`, `aula-video-research`, or more than one), and adds the paths, what a source is, the extra review items and the gates of the project. Refer to [How a project adds to the skills](../../packages/aula-method/METHOD.md#how-a-project-adds-to-the-skills). The [example project skill](../../examples/skills/example-video/SKILL.md) and the [bank video's guide](../../examples/bank-funding-and-solvency/GUIDE.md) are models.

## Next steps

- [Chapters](./chapters.md): the chapter format.
- [API](./api.md): the `m` namespace.
- [Kits](./kits.md): write your own components.
