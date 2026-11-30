# @beff/aula

The engine of [aula](https://github.com/lucasavila00/aula): narrated explainer videos from chapter modules. Chapters and kits import it: `import { m, defineChapter } from "@beff/aula"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`), over a Rust WebAssembly component that records each chapter as Lottie.

The `aula` command is in [`@beff/aula-cli`](https://www.npmjs.com/package/@beff/aula-cli). Read the [documentation](https://github.com/lucasavila00/aula#documentation) before you write a chapter. The production steps and the rules for scripts and pictures are in [`@beff/aula-method`](https://www.npmjs.com/package/@beff/aula-method).
