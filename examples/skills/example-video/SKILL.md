---
name: example-video
description: Make a new video or example of the aula repository, or continue, change or polish one, with the aula method.
---

This skill wraps the skill `aula-video` of `@beff/aula-method` (`packages/aula-method/skills/aula-video/SKILL.md`): for a new video, and for a change, the rest or the polish of a video that exists. This file adds only the rules of this repository.

- Videos: a real video is `projects/<lang>/<slug>/` (`projects/en/`, `projects/pt-br/`, `projects/es-419/`). An example or a test fixture is `examples/<slug>/`. Each has the video module `index.ts`. List a video only in the `videos` of the `index.ts` of its series, `projects/<lang>/index.ts` or `examples/index.ts`.
- Kit: `packages/example-kit/` (the package `example-kit`). A video module gives its `theme` to `AulaVideo`. It keeps only generic parts. Add a component to the kit only when two videos use it. A part that only one video uses stays in the folder of that video.
- Rules: the aula method's RULES.md, and the video's own `GUIDE.md` when the video has one (`examples/bank-funding-and-solvency/GUIDE.md`). A video with no guide gives its colours in its storyboard header.
- Bank video: its theme adds its own rule (`examples/bank-funding-and-solvency/accounting.ts`, the accounting rule) to the rules of the method.
- Commands: `pnpm aula <command> <folder>` from the repository root, with the folder of the video or of the series, such as `projects/en/<slug>` or `examples/<slug>`.
- Sources: files of this repository, as paths from the repository root. `aula check` checks that each path is a file. Research (`aula-video-research`) is not used here.
- More blocking items of the text review and the picture review: when the video has a guide, each picture obeys it: for the bank video, each balance sheet obeys the accounting rule, and a general mechanism is drawn on an unnamed institution.
- Text gate: none.
- Watch gate: a maintainer watches the video in `pnpm aula web` on the branch of the pull request that changes it.
