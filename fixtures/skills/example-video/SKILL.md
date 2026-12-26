---
name: example-video
description: Make a new video or fixture of the aula repository, or continue, change or polish one, with the aula method.
---

This skill wraps the skill `aula-video` of `@beff/aula-method` (`packages/aula-method/skills/aula-video/SKILL.md`): for a new video, and for a change, the rest or the polish of a video that exists. This file adds only the rules of this repository.

- Videos: a real video is `projects/<lang>/<id>/` (`projects/en/`, `projects/pt-br/`, `projects/es/`); a fixture is `fixtures/<id>/`, or a folder named by its id in a fixture playlist (`fixtures/playlist/`, `fixtures/short/`, `fixtures/kit-logo/`). Each has the video module `index.ts`, and each chapter module is directly in that folder. Put code that two or more videos import in `shared/`. List a video only in the `videos` of the `index.ts` of its playlist, `projects/<lang>/index.ts` or `fixtures/index.ts`. `aula check` warns `repository-layout` and `repository-import` outside this layout.
- Kit: `examples/example-kit/`. Import it as a package: `from "example-kit"`. The `theme.ts` of the repository gives its `theme` to each video. It keeps only generic parts. Add a component to the kit only when two videos use it. A part that only one video uses stays in the folder of that video.
- Rules: the aula method's RULES.md, and the video's own `GUIDE.md` when the video has one (`fixtures/bank-funding-and-solvency/GUIDE.md`). A video with no guide gives its colours in its storyboard header.
- Bank video: its theme adds its own rule (`fixtures/bank-funding-and-solvency/accounting.ts`, the accounting rule) to the rules of the method.
- Commands: `pnpm aula <command>` in `projects/<lang>` or `fixtures`.
- Sources: files of this repository, as paths from that folder. `aula check` checks that each path is a file. Research (`aula-video-research`) is not used here.
- More blocking items of the text review and the picture review: when the video has a guide, each picture obeys it: for the bank video, each balance sheet obeys the accounting rule, and a general mechanism is drawn on an unnamed institution.
- Text gate: none.
- Watch gate: a maintainer watches the video on the site of `pnpm aula build` of the branch of the pull request that changes it.
