# aula

aula is the tool that a coding agent uses to make narrated explainer videos. You ask the agent for a video. The agent writes it with aula. You watch it in the browser.

## Why aula?

- **Made for agents**: aula has a video format, a production skill and checks. The agent writes, checks and fixes the video without your help.
- **The script is the clock**: each animation starts on the words that go with it, and takes the share or the seconds that its `show` gives. Nobody types a start time. Refer to [How long a move takes](./docs/agents/chapters.md#how-long-a-move-takes).
- **A voice included**: aula speaks the script on your machine with [aula-voice](https://github.com/lucasavila00/aula-voice) (WebAssembly, with only Node).
- **Watch in the browser**: `aula web` plays the video. When you like it, you are done.

## A chapter

The agent writes chapters such as this one.

```ts
import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

/** A unit square at `center`. */
const tile = (center: m.Point) => m.Square({ sideLength: 1 }).setFill(m.YELLOW, { opacity: 0.5 }).moveTo(center);

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  rows: () => {
    const first = tile([-0.5, 0.5]);
    const more = [tile([0.5, 0.5]), tile([-0.5, -0.5]), tile([0.5, -0.5])];
    const area = m.Text("area 1", { fontSize: 36 }).moveTo([0, -1.6]);

    return [
      paragraph(),
      say`A square with sides of one unit has an area of one.`,
      show`a yellow unit square fades in, with its area under it``25%`((s) => {
        s.play(m.FadeIn(first), m.FadeIn(area));
      }),

      paragraph(),
      say`Now double the length of each side.`,
      show`three more unit squares grow beside it, into a square of side two``25%`((s) => {
        s.play(...more.map((t) => m.GrowFromCenter(t)));
      }),
      say`The new square holds four unit squares, so its area is four.`,
      show`the area under the square changes from one to four``25%`((s) => {
        s.play(m.Transform(area, m.Text("area 4", { fontSize: 36 }).moveTo([0, -1.6])));
      }),
    ];
  },
});
```


## Install

Tell your coding agent: "Install the aula skills from https://github.com/lucasavila00/aula/tree/main/packages/aula-method". The agent installs the rest.

npm has three packages: `@beff/aula` (the engine), `@beff/aula-cli` (the `aula` command, one bundle with the narration and the web app) and `@beff/aula-method` (the method).

<details>
<summary>For agents and tools</summary>

- A chapter module default-exports `AulaChapter({ id, heading, metaphor, camera, rows })`. `camera` is the camera mode: how the picture moves while the chapter plays (`"push-in"`, `"drift"`, `"breathe"` or `"off"`). Refer to [Camera modes](./docs/agents/chapters.md#camera-modes). `rows` returns a flat list: `paragraph(notes?, check?)`, ``say`text` `` and ``` show`note``25%`((s) => …) ```. Each `show` gives its timing; there is no default. Refer to [How long a move takes](./docs/agents/chapters.md#how-long-a-move-takes). A ``` show`note``25%` ``` with no function is an open move.
- The text and the notes are data: aula reads them without running animation code. Animation functions run only when aula draws.
- The text of each `say` and `show` is a tagged template on the line of the call, so `grep` gives the script and each finding is a `file:line:col` address.
- The animation API is Manim CE in camelCase on `m` (`m.<ManimName>`). Refer to [API](./docs/agents/api.md).
- Diagnostics are messages with the fix. Refer to [CLI](./docs/agents/cli.md#diagnostics).
- A video is one folder: `index.ts` (an `AulaVideo`), the chapter modules and the other files of the video. A series is a folder whose `index.ts` is an `AulaSeries` of videos. Each command takes the path of the root: the folder of a video or of a series. `aula site` makes a website of a series.
- Commands: `check`, `timeline`, `preview`, `web`, `site`, `export`, and `tokens` (the token ids of texts, for the training data of the narrator).
- Kits are plain TypeScript functions. A kit adds its own checks. aula has no domain components.
- The production steps are in the skills [`aula-video-research`](./packages/aula-method/skills/aula-video-research/SKILL.md), [`aula-video-new`](./packages/aula-method/skills/aula-video-new/SKILL.md), [`aula-video-edit`](./packages/aula-method/skills/aula-video-edit/SKILL.md) and [`aula-video-polish`](./packages/aula-method/skills/aula-video-polish/SKILL.md) of `@beff/aula-method`, with their shared [METHOD.md](./packages/aula-method/METHOD.md), with [RULES.md](./packages/aula-method/RULES.md) and [REVIEW.md](./packages/aula-method/REVIEW.md).

</details>

## Layers

| Layer | Packages | What it has |
| --- | --- | --- |
| Core | `@beff/aula`, `@beff/aula-cli` | The engine and `m`. The rows (`paragraph`, `say`, `show`), the `metaphor` and `storyboard` fields. The eight commands. The structure and picture checks. |
| Framework | `@beff/aula-method` | One way to make a video: the production skills (`aula-video-research`, `aula-video-new`, `aula-video-edit`, `aula-video-polish`), the rules for scripts, storyboards and pictures, the review rubric, and the ``paragraph`mechanism`({ sources })`` checks. |
| Project | yours | Your kit and theme, your domain checks, your sources, your guide, and a short skill with your review items and gates. The [example videos](./examples) and the [example kit](./packages/example-kit) are a complete example. |

Dependencies go in one direction: project, then framework, then core. The core never imports the framework.

## Documentation

### For people

| Page                                                 | Contents                                                  |
| ---------------------------------------------------- | --------------------------------------------------------- |
| [What aula is](./docs/humans/what-is-aula.md)         | What aula does for you, and what the agent does.          |
| [Set up](./docs/humans/set-up.md)                     | The skills, and where your sources are.                   |
| [Ask for a video](./docs/humans/ask-for-a-video.md)   | What to tell the agent.                                   |
| [Watch the video](./docs/humans/watch.md)             | Watch in `aula web`, ask for changes, and finish.         |

### For agents

| Page                                                | Contents                                                                         |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| [Getting started](./docs/agents/getting-started.md) | Install the packages and tools, make and check a first video.                    |
| [Chapters](./docs/agents/chapters.md)               | `AulaChapter`, `paragraph`, `say`, `show`, `s.play`, and the timing rules.       |
| [API](./docs/agents/api.md)                         | The `m` namespace, the differences from Manim CE, and what `m` does not have.    |
| [Kits](./docs/agents/kits.md)                       | Components, options, themes, domain checks and kit tests.                        |
| [CLI](./docs/agents/cli.md)                         | Every command, its options and its output.                                       |
| [Narration](./docs/agents/narration.md)             | The narrator (aula-voice), the requirements, word timings and reproducibility.   |
| [Web app](./docs/agents/web.md)                     | `aula web`, `aula site`, the narrator and the model file.          |
| [Examples](./docs/agents/examples.md)               | The example videos and what each one shows.                                      |
| [Development](./docs/agents/development.md)         | The repository layout, the checks and the releases.                              |
| [Known issues](./docs/agents/known-issues.md)       | Limits that we keep for now. Do not report them again.                           |
| [METHOD.md](./packages/aula-method/METHOD.md)       | The production steps that the agent follows, with the skills `aula-video-research`, `aula-video-new`, `aula-video-edit` and `aula-video-polish`. |
| [RULES.md](./packages/aula-method/RULES.md)         | The rules for scripts, storyboards and pictures.                                 |
| [REVIEW.md](./packages/aula-method/REVIEW.md)       | The review rubric: what blocks and what is polish.                               |

## Contributing

Read [AGENTS.md](./AGENTS.md) for the rules of this repository.
