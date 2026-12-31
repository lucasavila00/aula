# @beff/aula-method

The aula method: one way to make a narrated explainer video with [aula](https://github.com/lucasavila00/aula). It is a layer over the engine (`@beff/aula`) and the `aula` command (`@beff/aula-cli`). The engine never imports it.

| File | Contents |
| --- | --- |
| [skills/aula-video-research/SKILL.md](skills/aula-video-research/SKILL.md) | The skill `aula-video-research`: find the sources for a video, and save one file of word-for-word extracts for each source in `notes/<video>/`. It writes no script. |
| [skills/aula-video/SKILL.md](skills/aula-video/SKILL.md) | The skill `aula-video`: make a new video, or change a video that exists. It starts at the earliest step that is missing or rejected (sources, plan, objects, script and storyboard, animation), does each step after it, and keeps the rest. |
| [METHOD.md](METHOD.md) | What the two skills share: the steps of the work and the check of each one, the commands, the effort levels, when a new agent pays off, and the rewrites. |
| [RULES.md](RULES.md) | The rules for scripts, storyboards and pictures. |
| [REVIEW.md](REVIEW.md) | What blocks a review, what is polish, and the text review and the picture review: the checks of the script and storyboard, and of the animation. |
| `reference/` | The reference of aula: [chapters](reference/chapters.md), [the API](reference/api.md), [kits](reference/kits.md), [the commands](reference/cli.md), [the runtime of a video](reference/runtime.md), [narration](reference/narration.md) and [the web app and a site](reference/site.md). A skill reads a file only when it needs it. |
| `src/` | ``paragraph`mechanism`({ sources })``, the paragraph of the method, `method`, the theme part of the rules of the method, and each rule for `aula check`. |

Each skill is a folder with its `SKILL.md`. It reads METHOD.md, RULES.md, REVIEW.md and `reference/` from the package. `npx -y @beff/aula-cli@latest install` installs the packages and links the skills into `.claude/skills/` and `.agents/skills/`.

A project writes a short skill that names the skill that it wraps (`aula-video`, `aula-video-research`, or both), and adds its sources, its guide, its extra rubric items and its gates. The project gives the theme part of the method in its `theme.ts` (`export default method`), and its kit can add its own rules in the `rules` of its theme, which adds up over the rules of the method. Refer to [How a project adds to the skills](METHOD.md#how-a-project-adds-to-the-skills).

## What it is

A set of rules, as a shared configuration of a linter, with the texts that tell an agent how to work. It knows the words of a script: paragraph, source, mechanism, move, caption.

## What it refuses

A function that each method needs. A new kind of item for a chapter looks right here, but it is in `@beff/aula`: the method uses only what each project can use. So another person can write another method in the same way.

## What it exports

| Export | Why a method has it |
| --- | --- |
| `paragraph` | A paragraph with its notes: its sources, and what the viewer must understand |
| `method` | The rules and the settings of the method, as a part of a theme |
| Each rule, for example `layoutOverlap`, `longParagraph` and `fileNames` | A project or a kit can take one rule alone |

## What it does not do

| Work | Who does it |
| --- | --- |
| Draw, and run a chapter | `@beff/aula` |
| Run the rules, and print the report | `aula check` of `@beff/aula-cli` |
| The look of a video | The kit of the project |

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package: it lists the changes of each release.
