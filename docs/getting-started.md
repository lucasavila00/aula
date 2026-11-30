# Getting started

You do not write the video yourself. You ask your coding agent for it, and the agent makes it with aula. This page sets up a project for your agent, then makes a first video with it.

## What you and the agent do

| You | The agent |
| --- | --- |
| Give the subject and the sources. | Writes the script and the storyboard from the sources, and cites a source for each paragraph. |
| Read the script, or listen to a draft in the browser. Ask for changes in plain words. | Has new reviewers check the text, and applies the changes. |
| | Narrates, animates each chapter, has the frames reviewed, and polishes them. |
| Watch the video. Ask for changes. | Renders the video, and changes the sentence or the picture that you name. |

The agent follows the production skill of `@beff/aula-method`. The checks of aula, not the agent's word, decide when a step is done.

## Install the packages

aula has three packages:

- `@beff/aula` is the engine. Chapters and kits import it.
- `@beff/aula-cli` is the `aula` command. It narrates, checks, renders and serves the web player.
- `@beff/aula-method` is the production method: the skill, the rules, the review rubric and the paragraph checks.

```bash
pnpm add @beff/aula @beff/aula-cli @beff/aula-method
```

aula also needs these tools. It does not install them:

- Node 24 or later.
- ffmpeg on the `PATH` (`brew install ffmpeg`, `apt-get install ffmpeg`).
- On Apple Silicon, [uv](https://docs.astral.sh/uv/) and Python 3.11 or later, for the narration on the GPU. Refer to [Narration](./narration.md#requirements).

You do not need Rust.

## Configure the workspace

The `aula` field of `package.json` makes its folder a workspace. It names the entry module that lists the projects, and the module that exports the `theme`. aula finds the nearest `package.json` with this field, from the working directory upward. This repository's root is an example:

<!-- snippet: package.json#aula -->
```json
"aula": {
  "entry": "packages/example-videos/index.ts",
  "theme": "example-kit"
}
```

| Field    | Description                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------- |
| `entry`  | The entry module. Its default export is the list of the projects, in order. The agent adds each new video to it. |
| `theme`  | A module specifier, resolved from the workspace root. Its `theme` export gives the colours and text sizes of the title card, the chapter cards and the docked heading. Refer to [Kits](./kits.md#themes). |

An entry module:

<!-- snippet: packages/doc-examples/entry.ts -->
```ts
// An entry module: its default export lists the projects, in order.
import firstVideo from "../example-videos/examples/first-video/index.ts";
import firstVideoDraft from "../example-videos/examples/first-video-draft/index.ts";

export default [firstVideo, firstVideoDraft];
```

## Give your agent the skill

Write a short project skill in the skills folder of your agent (for Claude Code, `.claude/skills/<name>/SKILL.md`). It tells the agent to follow the skill of `@beff/aula-method`, and adds only what is about your project:

- where the videos, the kit and your guide are;
- what a source is, and how a paragraph names it;
- extra review items, each blocking or polish;
- your gates: how you approve the script (step 4) and the video (step 11). With no gate, the agent continues.

The project skill of this repository's example videos:

<!-- snippet: packages/example-videos/skills/example-video/SKILL.md -->
```md
---
name: example-video
description: Make or change one example video of the aula repository with the aula method.
---

Read `packages/aula-method/SKILL.md` and do its steps. This file adds only the rules of this repository.

- Projects: `packages/example-videos/projects/<slug>/` for a full video, `packages/example-videos/examples/<slug>/` for a small example. List each project in `packages/example-videos/index.ts`.
- Kit: `packages/example-kit/`. Chapters use `kit.paragraph` in place of the method's `paragraph`. Add a component to the kit only when two projects use it.
- Rules: `packages/example-kit/GUIDE.md`.
- Commands: `pnpm aula <command>`, from the repository root.
- Step 1, sources: files of this repository, as paths from the repository root.
- Step 2, more blocking items: each path in `sources` is a file. Each balance sheet obeys the accounting rule of GUIDE.md. A general mechanism is drawn on an unnamed institution.
- Step 4, text gate: none.
- Step 11, watch gate: a maintainer watches the video on the pull request that changes it.
```

Refer to [How a project adds to this skill](../packages/aula-method/SKILL.md#how-a-project-adds-to-this-skill).

## Add a kit and a guide

These are optional. Add them when your videos share pictures or rules.

- **A kit** is a package of your own components, your palette and your `theme`. Its `paragraph` can add checks of your subject to the checks of the method. Refer to [Kits](./kits.md).
- **A guide** is a Markdown file with the rules of your subject: colour meanings, the invariants that each picture must obey, and examples of good and bad pictures. The method's [RULES.md](../packages/aula-method/RULES.md) has the general rules. [The example guide](../packages/example-kit/GUIDE.md) is a model.

## Put your sources in the workspace

The agent writes only what the sources say. Put your notes, articles or transcripts in a folder of the workspace, for example `notes/`. Each paragraph of the script names the files that support it, and the reviewers check each claim against them.

## Ask for a first video

Ask your agent, for example: "Make a short video that explains why doubling the side of a square makes its area four times bigger. Use my notes in `notes/`."

The agent writes the script and the storyboard, and the reviewers check them. Then the agent stops at your text gate, if your skill has one.

## Review the script

Read the script, with the line of each paragraph:

```bash
pnpm aula script <project>
```

Or listen to a draft in the browser:

```bash
pnpm aula web
```

`aula web` prints the address of a local page. The page plays each video with its narration. A picture that the agent has not animated yet holds still, so you can listen to the script before any animation. Refer to [Web app](./web.md).

Ask for changes in plain words: "Say that the area is four times bigger, not twice." The agent finds the sentence and changes it.

## Watch the video

When the agent has animated and reviewed the pictures, it renders the video:

```bash
pnpm aula render <project> out/<project>.mp4
```

`render` writes the video and its subtitles (`out/<project>.srt`). Watch it, and ask for changes. The agent knows where each sentence and each picture is.

## Next steps

- [The production skill](../packages/aula-method/SKILL.md): the steps that the agent follows.
- [The rules](../packages/aula-method/RULES.md) and [the review rubric](../packages/aula-method/REVIEW.md).
- [Examples](./examples.md): the example videos.
- For the agent: [Chapters](./chapters.md), [API](./api.md), [Kits](./kits.md) and [CLI](./cli.md).
