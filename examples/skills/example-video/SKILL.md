---
name: example-video
description: Make or change one video or example of the aula repository with the aula method.
---

Read `packages/aula-method/SKILL.md` and do its steps. This file adds only the rules of this repository.

- Projects: a real video is `projects/<slug>/`. An example or a test fixture is `examples/<slug>/`. Each has the project module `index.ts`. Do not list a project in another file.
- Kit: `packages/example-kit/` (the package `example-kit`). A project module gives its `theme` to `defineProject`. It keeps only generic parts. Add a component to the kit only when two projects use it. A part that only one project uses stays in that project's folder.
- Rules: the aula method's RULES.md, and the project's own `GUIDE.md` when the project has one (`examples/bank-funding-and-solvency/GUIDE.md`). A project with no guide gives its colours in its storyboard header.
- Bank project: its chapters use its own `paragraph` (`examples/bank-funding-and-solvency/paragraph.ts`, the accounting check) in place of the method's `paragraph`.
- Commands: `pnpm aula <command> <folder>` from the repository root, with the project folder, such as `projects/<slug>` or `examples/<slug>`.
- Step 1, sources: files of this repository, as paths from the repository root. `pnpm check:sources` checks that each path is a file.
- Step 2, more blocking items: when the project has a guide, each picture obeys it: for the bank project, each balance sheet obeys the accounting rule, and a general mechanism is drawn on an unnamed institution.
- Step 4, text gate: none.
- Step 9, watch gate: a maintainer watches the video in `pnpm aula web` on the branch of the pull request that changes it.
