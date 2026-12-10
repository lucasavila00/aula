---
name: example-video
description: Make a new video or example of the aula repository, or continue, change or polish one, with the aula method.
---

This skill wraps three skills of `@beff/aula-method`. For a new video, follow the skill `aula-video-new` (`packages/aula-method/skills/aula-video-new/SKILL.md`). For a change that the person asks for in a video that exists, or a list of review findings, follow the skill `aula-video-edit` (`packages/aula-method/skills/aula-video-edit/SKILL.md`). To polish or continue a video that exists, with no specific change, follow the skill `aula-video-polish` (`packages/aula-method/skills/aula-video-polish/SKILL.md`). This file adds only the rules of this repository.

- Videos: a real video is `projects/<slug>/`. An example or a test fixture is `examples/<slug>/`. Each has the video module `index.ts`. List a video only in the `videos` of the `index.ts` of its series, `projects/index.ts` or `examples/index.ts`.
- Kit: `packages/example-kit/` (the package `example-kit`). A video module gives its `theme` to `AulaVideo`. It keeps only generic parts. Add a component to the kit only when two videos use it. A part that only one video uses stays in the folder of that video.
- Rules: the aula method's RULES.md, and the video's own `GUIDE.md` when the video has one (`examples/bank-funding-and-solvency/GUIDE.md`). A video with no guide gives its colours in its storyboard header.
- Bank video: its chapters use its own `paragraph` (`examples/bank-funding-and-solvency/paragraph.ts`, the accounting check) in place of the method's `paragraph`.
- Commands: `pnpm aula <command> <folder>` from the repository root, with the folder of the video or of the series, such as `projects/<slug>` or `examples/<slug>`.
- Step 1, sources: files of this repository, as paths from the repository root. `aula check` checks that each path is a file. Research (`aula-video-research`) is not used here.
- Step 2, more blocking items: when the video has a guide, each picture obeys it: for the bank video, each balance sheet obeys the accounting rule, and a general mechanism is drawn on an unnamed institution.
- Step 4, text gate: none.
- Step 9, watch gate: a maintainer watches the video in `pnpm aula web` on the branch of the pull request that changes it.
