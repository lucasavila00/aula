# lonim

lonim makes narrated explainer videos from TypeScript chapter modules. A chapter holds the spoken script, the storyboard notes and the animations, in time order. The animation API is Manim CE in camelCase. lonim narrates the script with Kokoro and renders an MP4.

## Why lonim?

- **The script is the clock**: each `say` is the next words of the narration. The move of a `say` starts on its first spoken word. You do not write times.
- **Manim names**: everything Manim is `m.<ManimName>`: `m.Circle`, `m.FadeIn`, `m.UP`. If you know Manim, you know the API. Refer to [API](./docs/api.md).
- **Agent-first**: each `say` and `show` is on its own line, so `grep` prints the script. The text is data: lonim reads it with no animation code. Every problem is a diagnostic with a stable code and a `file:line:col` address. `--json` gives the same diagnostics as data. Refer to [Errors](./docs/errors.md).
- **Checks for teaching**: `lonim check` finds moves that come too close, objects that show too briefly, overlaps and late moves. A kit adds its own rules. They draw no frames.
- **Reproducible**: the CPU paths of narration and rendering give the same output on each run.
- **Your own kit**: lonim has no domain components. Each workspace writes a kit of plain functions. Refer to [Kits](./docs/kits.md).

## Example

<!-- snippet: packages/example-videos/examples/first-video/double-the-side.ts -->
```ts
import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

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

Render the video:

```bash
pnpm lonim render first-video out/first-video.mp4
```

## Install

```bash
pnpm add @beff/lonim @beff/lonim-cli
```

lonim also needs Node 24 and ffmpeg. On Apple Silicon, the narration also needs [uv](https://docs.astral.sh/uv/) with Python 3.11. Refer to [Getting started](./docs/getting-started.md).

## Documentation

| Page                                         | Contents                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/getting-started.md) | Install, a first video, `lonim check`, `lonim render` and `lonim web`.           |
| [Chapters](./docs/chapters.md)                   | `defineChapter`, `paragraph`, `say`, `show`, `s.play`, and the timing rules. |
| [API](./docs/api.md)                         | The `m` namespace, the differences from Manim CE, and what `m` does not have.    |
| [Kits](./docs/kits.md)                       | Components, options, themes, domain checks and kit tests.                        |
| [CLI](./docs/cli.md)                         | Every command, its options and its output.                                       |
| [Errors](./docs/errors.md)                   | The diagnostic format, and the cause and fix of each code.                       |
| [Narration](./docs/narration.md)             | Kokoro, the requirements, word timings and reproducibility.                      |
| [Web app](./docs/web.md)                     | `lonim web`, the GitHub Pages build, the settings and the narration API.         |
| [Examples](./docs/examples.md)               | The example videos and what each one shows.                                      |
| [Development](./docs/development.md)         | The repository layout, the checks and the releases.                              |
| [GUIDE.md](./packages/lonim/GUIDE.md)        | The rules for scripts, pictures and reviews.                                     |

## Contributing

Read [AGENTS.md](./AGENTS.md) for the rules of this repository.
