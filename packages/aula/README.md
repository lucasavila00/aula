# @beff/aula

The types of [aula](https://github.com/lucasavila00/aula): narrated explainer videos from chapter modules. Chapters and kits import it: `import { m, AulaChapter } from "@beff/aula"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`).

The package has only types, for `tsc` and the editor. The code is in the `aula` program of the same version, which runs the chapters.

The `aula` command is in [`@beff/aula-cli`](https://www.npmjs.com/package/@beff/aula-cli). Read the [documentation](https://github.com/lucasavila00/aula#documentation) before you write a chapter. The production steps and the rules for scripts and pictures are in [`@beff/aula-method`](https://www.npmjs.com/package/@beff/aula-method).

## Upgrading

Read [CHANGELOG.md](CHANGELOG.md) in this package for each release: it lists the breaking changes and the steps to migrate.
