# Getting started

The agent makes the video. The person watches it in `aula web` on their computer, or as the MP4 of `aula export` in Claude chat or a cloud session. To make or change a video, follow the skill [`aula-video`](../../packages/aula-method/skills/aula-video/SKILL.md). To find sources, follow [`aula-video-research`](../../packages/aula-method/skills/aula-video-research/SKILL.md).

## Install the packages

You need Node 26 or later. When `node --version` is older, put Node 26 first on `PATH`: `export PATH="$(dirname "$(npx -y node@26 -p process.execPath)"):$PATH"`. `aula export` also needs [ffmpeg](https://ffmpeg.org).

```bash
npx -y @beff/aula-cli@latest install
```

It adds the three aula packages at one version, and `typescript` and `@types/node`, with the package manager of the lockfile (npm when there is none). It writes a `tsconfig.json` when there is none. It links the skills into `.claude/skills/` and `.agents/skills/`. Run it again to update. When a step fails (for example, the agent cannot write `.claude/`), the other steps still run, and the error tells what to do next.

## Make a first video

A root is the folder of an `aula.json`. Make these files in it:

```text
aula.json
theme.ts
video.ts
double-the-side.ts
```

`aula.json` names the entry module, the theme module and the language ([CLI](./cli.md#arguments)):

```json
{ "entry": "./video.ts", "theme": "./theme.ts", "language": "en" }
```

`theme.ts` gives the theme of the method, with its rules, and the music track:

```ts
import { m } from "@beff/aula";
import { method } from "@beff/aula-method";

export default m.mergeTheme(method(), { music: { track: "major-125" } });
```

`video.ts` exports the video. An `id` has lowercase letters, digits and `-`. The video imports only its own files and packages.

```ts
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "first-video",
  title: say`First Video`,
  music: { seed: "first-video" },
  storyboard: `The script and the storyboard notes, with no animation code.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./double-the-side.ts")],
});
```

Each chapter and the thumbnail is an `import()`: the page loads a chapter only when it plays the video. `thumbnail.ts` draws the picture of the video in the lists of the site.

```ts
import { AulaThumbnail, m } from "@beff/aula";

export default AulaThumbnail((theme) => m.Square({ sideLength: 4, color: theme.picture.accent }));
```

Write the script first. A ``` show`note``25%` ``` with no function is an open move: a hold. `25%` is its share of the `say` above it.

```ts
import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  timeline: () => [
    paragraph(),
    say`A square with sides of one unit has an area of one.`,
    show`a yellow unit square fades in, with its area under it``25%`,
  ],
});
```

Refer to [Chapters](./chapters.md) for each call.

## Check and watch

Run each command in the root, or give `--root <folder>`.

```bash
pnpm aula check
pnpm aula timeline
pnpm aula web
```

- `check` is the gate. The first run downloads the narrator (about 34 MB).
- `timeline` is your view: each item with its second and its findings.
- `web` is for the person. Give the person its address.

## Animate the moves

Give each `show` its function: ``` show`note``25%`((s) => { … }) ```. Do not change the texts.

```bash
pnpm exec tsc --noEmit
pnpm aula check double-the-side
pnpm aula preview /tmp/preview double-the-side
```

Run `tsc` first: it finds a wrong name of `m`. Open each contact sheet of `preview` with your image tool ([CLI](./cli.md#preview)).

## Give the video to the person

The work is done when the person likes the video. On the person's computer, give the address of `aula web`. In Claude chat or a cloud session, the person cannot open that address: run `pnpm aula export out/first-video.mp4` ([CLI](./cli.md#export)), give the MP4 file, and export again after each change. The same command makes a file to send. To host the videos, run `pnpm aula site site-out` ([CLI](./cli.md#site)).
