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
- Step 10, watch gate: a maintainer watches the video in `pnpm aula web` on the branch of the pull request that changes it.
