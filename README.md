# aula

**Ask an AI agent for an explainer video. aula is what the agent uses to make it.**

You tell your coding agent what the video must teach and where the facts come from. The agent writes the script, plans the pictures, animates them and renders a narrated MP4. aula gives the agent everything it needs for this: a project format, a step-by-step production skill, checks that catch mistakes, a natural voice, and a renderer. You review the script and watch the result.

## How it works

1. **You ask.** For example: "Make a 5-minute video that explains why doubling a square's side makes its area four times bigger. Use my notes in `notes/`."
2. **The agent writes the script and the storyboard.** It follows aula's production skill: what the voice says, and under each sentence, what the viewer sees.
3. **You review the script.** Read it, or listen to the video in the browser with `aula web`. Ask for changes in plain words.
4. **The agent animates and checks.** aula's checks find problems that a person would see in the video: moves that come too fast, text that shows too briefly, things that overlap. The agent fixes them before you see the video.
5. **You watch the video.** `aula render` writes the MP4 and its subtitles. Ask for changes; the agent knows where each sentence and picture is.

## What aula gives the agent

- **A project format.** A video is a set of chapter files. Each sentence the voice says, and each change on screen, is one line, so changes are small and easy to review.
- **A production skill.** The steps from a subject to a finished video: write, review, narrate, animate, review the pictures, polish, render.
- **Checks.** `aula check` reports each problem with its line and the fix.
- **A voice.** The narration uses Kokoro and runs on your machine. The narration is the clock: each animation starts on the words that go with it.
- **A renderer and a player.** `aula web` plays the video in the browser and updates when the files change. `aula render` exports an MP4 when you need a file.
- **Your own pictures.** Pictures you use again and again (a chart, a diagram, a character) go in a small kit of your own. [Kits](./docs/kits.md) shows how.

## What a chapter looks like

The agent writes chapters like this one: two paragraphs, one square, then four.

<!-- snippet: packages/example-videos/examples/first-video/double-the-side.ts -->
```ts
import { m, defineChapter, paragraph, say, show } from "@beff/aula";

/** A unit square at `center`. */
const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default defineChapter({
  heading: "Double the side",
  metaphor: "a square tiled with unit squares.",
  rows: () => {
    const first = tile([-0.5, 0.5]);
    const more = [tile([0.5, 0.5]), tile([-0.5, -0.5]), tile([0.5, -0.5])];
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);

    return [
      paragraph(),
      say("A square with sides of one unit has an area of one."),
      show("a yellow unit square fades in, with its area under it", (s) => {
        s.play(m.FadeIn(first), m.FadeIn(area), { runTime: 0.8 });
      }),

      paragraph(),
      say("Now double the length of each side."),
      show("three more unit squares grow beside it, into a square of side two", (s) => {
        s.play(...more.map((t) => m.GrowFromCenter(t)), { runTime: 0.8 });
      }),
      say("The new square holds four unit squares, so its area is four."),
      show("the area under the square changes from one to four", (s) => {
        s.play(m.Transform(area, m.Text("area 4", { fontSize: 36 }).moveTo([0, -1.6])), { runTime: 0.8 });
      }),
    ];
  },
});
```

Render it:

```bash
pnpm aula render first-video out/first-video.mp4
```

## Install

```bash
pnpm add @beff/aula @beff/aula-cli @beff/aula-method
```

You also need Node 24 and ffmpeg. On Apple Silicon, the voice also needs [uv](https://docs.astral.sh/uv/) with Python 3.11. [Getting started](./docs/getting-started.md) sets up a project for your agent.

<details>
<summary>For agents and tools</summary>

- A chapter module default-exports `defineChapter({ heading, metaphor, rows })`. `rows` returns a flat list: `paragraph(check?)`, `say(text)` and `show(note, (s) => …)`. A `show` with no function is an open move.
- The text and the notes are data: aula reads them without running animation code. Animation functions run only when aula draws.
- Each `say` and `show` is one literal on its own line, so `grep` gives the script and each finding is a `file:line:col` address.
- The animation API is Manim CE in camelCase on `m` (`m.<ManimName>`). Refer to [API](./docs/api.md).
- Diagnostics are messages with the fix, with `--json` for machines. Refer to [CLI](./docs/cli.md#diagnostics).
- Commands: `check`, `narrate`, `preview`, `render`, `web`, `script`, `timeline`.
- Kits are plain TypeScript functions. A kit adds its own checks. aula has no domain components.
- The production steps are in [SKILL.md](./packages/aula-method/SKILL.md) of `@beff/aula-method`, with [RULES.md](./packages/aula-method/RULES.md) and [REVIEW.md](./packages/aula-method/REVIEW.md).

</details>

## Layers

| Layer | Packages | What it has |
| --- | --- | --- |
| Core | `@beff/aula`, `@beff/aula-cli` | The engine and `m`. The rows (`paragraph`, `say`, `show`), the `metaphor` and `storyboard` fields. The seven commands. The structure and timing checks. |
| Framework | `@beff/aula-method` | One way to make a video: the production skill, the rules for scripts, storyboards and pictures, the review rubric, and the `paragraph({ sources, mechanism, labels })` checks. |
| Project | yours | Your kit and theme, your domain checks, your sources, your guide, and a short skill with your review items and gates. The [example videos](./packages/example-videos) and the [example kit](./packages/example-kit) are a complete example. |

Dependencies go in one direction: project, then framework, then core. The core never imports the framework.

## Documentation

| Page                                         | Contents                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/getting-started.md) | Set up a project for your agent, ask for a first video, review it and watch it. |
| [Chapters](./docs/chapters.md)                   | `defineChapter`, `paragraph`, `say`, `show`, `s.play`, and the timing rules. |
| [API](./docs/api.md)                         | The `m` namespace, the differences from Manim CE, and what `m` does not have.    |
| [Kits](./docs/kits.md)                       | Components, options, themes, domain checks and kit tests.                        |
| [CLI](./docs/cli.md)                         | Every command, its options and its output.                                       |
| [Narration](./docs/narration.md)             | Kokoro, the requirements, word timings and reproducibility.                      |
| [Web app](./docs/web.md)                     | `aula web`, the GitHub Pages build, the settings and the narration API.         |
| [Examples](./docs/examples.md)               | The example videos and what each one shows.                                      |
| [Development](./docs/development.md)         | The repository layout, the checks and the releases.                              |
| [SKILL.md](./packages/aula-method/SKILL.md)  | The production steps that the agent follows.                                    |
| [RULES.md](./packages/aula-method/RULES.md)  | The rules for scripts, storyboards and pictures.                                 |
| [REVIEW.md](./packages/aula-method/REVIEW.md) | The review rubric: what blocks and what is polish.                              |

## Contributing

aula was called lonim before.


Read [AGENTS.md](./AGENTS.md) for the rules of this repository.
