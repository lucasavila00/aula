# @beff/aula

The engine of [aula](https://github.com/lucasavila00/aula): narrated explainer videos from chapter modules. Chapters and kits import it: `import { m, defineChapter } from "@beff/aula"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`), over a Rust WebAssembly component that records each chapter as Lottie.

Chapter checks and renders for a consumer test harness come from `@beff/aula/check` (`checkChapter`, `readChapter`, `renderChapter`, …): each call loads the engine on first use. There is no setup file and no `loadEngine` step.

The `aula` command is in [`@beff/aula-cli`](https://www.npmjs.com/package/@beff/aula-cli). Read the [documentation](https://github.com/lucasavila00/aula#documentation) before you write a chapter. The production steps and the rules for scripts and pictures are in [`@beff/aula-method`](https://www.npmjs.com/package/@beff/aula-method).

## Licenses

aula's own code is MIT; the engine includes eSpeak NG, GPL-3.0-or-later, so the package as a whole is MIT AND GPL-3.0-or-later. The engine component also has third-party code and data, with their own licenses, in `dist/licenses/`: eSpeak NG (GPL-3.0-or-later), misaki (Apache-2.0), spaCy (MIT), Skia's PathOps (BSD-3-Clause, ported to Rust by valo-pathops, MIT) and the fonts Nunito Sans, JetBrains Mono and Noto Sans (SIL Open Font License 1.1).
