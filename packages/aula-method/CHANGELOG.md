# @beff/aula-method

## 0.1.0

### Minor Changes

- 2971a1b: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

- d020001: `@beff/aula-method` is one way to make a narrated explainer video with aula. The core packages never import it.

  - `SKILL.md`: the production steps and a brief for each role (writer, animator, reviewers).
  - `RULES.md`: the rules for scripts, storyboards and pictures. `REVIEW.md`: the review rubric.
  - `` paragraph`mechanism`({ sources }, check?) ``: the checks of the rules that a program can check. Each paragraph has its sources (each path must be a file) and its mechanism. A text on screen has at most three words and does not repeat the narration. A dashed shape has an attribution text near it. About eight labels on screen at most. The video ends with a recap paragraph. A kit adds its own checks with `check`.

### Patch Changes

- cc50ab9: The CLI has no native inference code. `onnxruntime-node` is no longer a dependency of `@beff/aula-cli`, so the install has no install script and does not download the 245 MB NuGet package of CUDA providers on Linux x86-64. The install is approximately 290 MB smaller on each platform.

  - The CLI's narrator depends on the machine. On Apple Silicon, it is Kokoro v1.0 (`bf_emma`) on MLX, as before. On other machines (Linux, Intel Macs, Windows), it is tiny-voca (`M2`) on the WebAssembly build of ONNX Runtime Web, which is in the CLI bundle. tiny-voca needs no Python and downloads approximately 29 MB on first use. Kokoro on the CPU is removed.
  - On Apple Silicon, Kokoro's clock (`time`, for `preview`, `timeline` and the `aula web` server) runs on MLX: the model stops after its duration predictor. The duration predictor file (56 MB, `~/.cache/aula/models/kokoro-v1.0-durations/`) is no longer used, and you can delete that folder. The Kokoro ONNX model in `~/.cache/aula/models/kokoro-v1.0-timestamped/` is also no longer used by the CLI: only its tokenizer and voice are read.
  - The web app's narrator of the `aula web` server is now "The narrator of this computer": Kokoro on Apple Silicon, else tiny-voca. The page narrates the cues of that narrator again one time, because its speech has a new key.
  - tiny-voca in the CLI and in the browser run the same model call, so they give the same word times.

- dde4fb5: aula has one narrator now: tiny-voca, on every machine. Kokoro is removed: Kokoro on MLX (the CLI on Apple Silicon, with uv and Python) and Kokoro on WebGPU (the web app). The web app has no narrator setting: `aula web` speaks with the narrator of the server, and the GitHub Pages build speaks with tiny-voca in the browser. The narration needs only Node. `aula tokens` stays, with the same output.
- Updated dependencies [2971a1b]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
- Updated dependencies [d020001]
  - @beff/aula@0.1.0
