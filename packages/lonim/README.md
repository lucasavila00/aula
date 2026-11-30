# @beff/lonim

The engine of [lonim](https://github.com/lucasavila00/lonim): narrated explainer videos from chapter modules. Chapters and kits import it: `import { m, defineChapter } from "@beff/lonim"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`), over a Rust WebAssembly component that records each chapter as Lottie.

The `lonim` command is in [`@beff/lonim-cli`](https://www.npmjs.com/package/@beff/lonim-cli). Read the [documentation](https://github.com/lucasavila00/lonim#documentation) and [GUIDE.md](GUIDE.md) before you write a chapter.
