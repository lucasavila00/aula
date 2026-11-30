# aula

**Make narrated explainer videos by writing what you say and what the viewer sees.**

You write a video as a short script. Each sentence is something the voice says, and below it you describe what changes on screen. aula speaks your script with a natural voice, starts each animation on the words that go with it, and gives you a finished MP4. You never set a time by hand.

## How you make a video

1. **Write the script.** Split it into chapters. Under each sentence, write a note about what the viewer sees, for example "three more squares grow beside it".
2. **Listen to a draft.** Run `aula web` and open the page. You hear the narration with the pictures you have so far, before you write any animation.
3. **Animate.** Turn each note into an animation, with the Manim names you may already know (`m.Circle`, `m.FadeIn`, `m.Transform`). The page updates when you save.
4. **Check.** `aula check` tells you what to fix: a move that comes too soon after another, text that shows too briefly, things that overlap. Each problem names its line and the fix.
5. **Render.** `aula render` writes the final video and its subtitles.

## Example

A chapter with two paragraphs: one square, then four.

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
pnpm add @beff/aula @beff/aula-cli
```

You also need Node 24 and ffmpeg. On Apple Silicon, the voice also needs [uv](https://docs.astral.sh/uv/) with Python 3.11. [Getting started](./docs/getting-started.md) walks you through your first video.

## What you get

- **Timing for free.** The narration is the clock. When you change a sentence, the animations move with it.
- **A voice included.** The narration uses Kokoro and runs on your machine. Only the sentences that changed are spoken again.
- **Fast feedback.** A draft plays in the browser as soon as the script exists. When you save a file, the changed chapters update.
- **Your own visual language.** Put the pictures you use again and again (a chart, a diagram, a character) in a small kit of your own. [Kits](./docs/kits.md) shows how.

<details>
<summary>For agents and tools</summary>

- A chapter module default-exports `defineChapter({ heading, metaphor, rows })`. `rows` returns a flat list: `paragraph(check?)`, `say(text)` and `show(note, (s) => …)`. A `show` with no function is an open move.
- The text and the notes are data: aula reads them without running animation code. Animation functions run only when aula draws.
- Each `say` and `show` is one literal on its own line, so `grep` gives the script and each finding is a `file:line:col` address.
- The animation API is Manim CE in camelCase on `m` (`m.<ManimName>`). Refer to [API](./docs/api.md).
- Diagnostics are messages with the fix, with `--json` for machines. Refer to [CLI](./docs/cli.md#diagnostics).
- Commands: `check`, `narrate`, `preview`, `render`, `web`, `script`, `timeline`.
- Kits are plain TypeScript functions. A kit adds its own checks. aula has no domain components.

</details>

## Documentation

| Page                                         | Contents                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/getting-started.md) | Install, a first project, `aula check`, `aula render` and `aula web`.            |
| [Chapters](./docs/chapters.md)                   | `defineChapter`, `paragraph`, `say`, `show`, `s.play`, and the timing rules. |
| [API](./docs/api.md)                         | The `m` namespace, the differences from Manim CE, and what `m` does not have.    |
| [Kits](./docs/kits.md)                       | Components, options, themes, domain checks and kit tests.                        |
| [CLI](./docs/cli.md)                         | Every command, its options and its output.                                       |
| [Narration](./docs/narration.md)             | Kokoro, the requirements, word timings and reproducibility.                      |
| [Web app](./docs/web.md)                     | `aula web`, the GitHub Pages build, the settings and the narration API.         |
| [Examples](./docs/examples.md)               | The example videos and what each one shows.                                      |
| [Development](./docs/development.md)         | The repository layout, the checks and the releases.                              |
| [GUIDE.md](./packages/aula/GUIDE.md)        | The rules for scripts, pictures and reviews.                                     |

## Contributing

aula was called lonim before.


Read [AGENTS.md](./AGENTS.md) for the rules of this repository.
