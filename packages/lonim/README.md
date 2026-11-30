# @beff/lonim

The engine of [lonim](https://github.com/lucasavila00/lonim): narrated explainer videos from scene modules. Scenes and kits import it: `import { m, defineScene } from "@beff/lonim"`. Everything Manim is `m.<ManimName>` (`m.Circle`, `m.FadeIn`, `m.UP`, the type `m.Mobject`), over a Rust WebAssembly component that records each section as Lottie.

The `lonim` command is in [`@beff/lonim-cli`](https://www.npmjs.com/package/@beff/lonim-cli). Read [GUIDE.md](GUIDE.md) before you write a scene, and the repository [README](https://github.com/lucasavila00/lonim#readme) for the setup and commands.
