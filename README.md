# aula

aula is the tool that a coding agent uses to make narrated explainer videos. You ask the agent for a video. The agent writes it with aula. You watch it in the browser.

## Why aula?

- **Made for agents**: aula has a project format, a production skill and checks. The agent writes, checks and fixes the video without your help.
- **The script is the clock**: each animation starts on the words that go with it. Nobody sets times.
- **A voice included**: aula speaks the script with Kokoro, on your machine.
- **Watch in the browser**: `aula web` plays the video. When you like it, you are done. An MP4 file is optional.

## A chapter

The agent writes chapters such as this one.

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


## Install

```bash
pnpm add @beff/aula @beff/aula-cli
```

aula needs Node 24 and ffmpeg. On Apple Silicon, it also needs [uv](https://docs.astral.sh/uv/) and Python 3.11. Refer to [Getting started](./docs/getting-started.md).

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
