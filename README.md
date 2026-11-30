# lonim

lonim makes narrated explainer videos from TypeScript chapter modules. A chapter holds the spoken script, the storyboard notes and the animations, in time order. The animation API is Manim CE in camelCase. lonim narrates the script with Kokoro and renders an MP4.

## Why lonim?

- **The script is the clock**: each `say` is the next words of the narration. The move of a `say` starts on its first spoken word. You do not write times.
- **Manim names**: everything Manim is `m.<ManimName>`: `m.Circle`, `m.FadeIn`, `m.UP`. If you know Manim, you know the API. Refer to [API](./docs/api.md).
- **Agent-first**: each `say` and `show` is on its own line, so `grep` prints the script. The text is data: lonim reads it with no animation code. Every problem is a diagnostic with a stable code and a `file:line:col` address. `--json` gives the same diagnostics as data. Refer to [Errors](./docs/errors.md).
- **Checks for teaching**: `lonim check` and `lonim lint` find moves that come too close, objects that show too briefly, overlaps and late moves. A kit adds its own rules, for example labels that repeat the narration. They draw no frames.
- **Reproducible**: the CPU paths of narration and rendering give the same output on each run.
- **Your own kit**: lonim has no domain components. Each workspace writes a kit of plain functions. Refer to [Kits](./docs/kits.md).

## Example

<!-- snippet: packages/example-videos/examples/two-columns/a-bank-in-two-columns.ts -->
```ts
import { m, defineChapter, say, show } from "@beff/lonim";
import { kit } from "example-kit";
const README = "packages/lonim/README.md";

export default defineChapter({
  heading: "A bank in two columns",
  metaphor: "the bank as a two-column balance sheet.",
  rows: () => {
    const LOANS = [kit.row("loans", 60, kit.ASSET)];
    const DEPOSITS = [kit.row("deposits", 45, kit.LIAB)];

    const sheet = kit.BalanceSheet([], [], {
      unit: 0.07,
      center: [0, 0.2],
      width: 3,
      gap: 0.5,
      headers: false,
    });

    return [
      kit.paragraph({
        sources: [README],
        mechanism: "what a bank owns stands on the left, what it owes on the right.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("A bank owns loans. On the other side,"),
      show("the loans block rises on the left, matched by gold equity on the right", (s) => {
        s.add(sheet);
        s.play(sheet.to({ assets: LOANS }), { runTime: 0.8 });
      }),
      say("it owes deposits."),
      show("a deposits block slides under the equity, which shrinks to the gap above it", (s) => {
        s.play(sheet.to({ assets: LOANS, liabilities: DEPOSITS }), { runTime: 0.8 });
      }),

      kit.paragraph({
        sources: ["recap"],
        mechanism: "equity is the difference between the columns.",
        labels: ["loans", "deposits", "equity"],
      }),
      say("So"),
      say("equity is the gap between them."),
      show("the gold equity block pulses", (s) => {
        s.play(m.Indicate(sheet.block("equity")), { runTime: 0.8 });
      }),
    ];
  },
});
```

Build the video:

```bash
pnpm lonim build two-columns
```

## Install

```bash
pnpm add @beff/lonim @beff/lonim-cli
```

lonim also needs Node 24, ffmpeg, and [uv](https://docs.astral.sh/uv/) with Python 3.11 for the narration. Refer to [Getting started](./docs/getting-started.md).

## Documentation

| Page                                         | Contents                                                                         |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/getting-started.md) | Install, a first video, `lonim check`, `lonim build` and `lonim web`.            |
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
