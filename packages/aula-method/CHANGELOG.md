# @beff/aula-method

## 0.1.0

### Minor Changes

- 6a79678: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

- 6a79678: `@beff/aula-method` is one way to make a narrated explainer video with aula. The core packages never import it.

  - `SKILL.md`: the production steps and a brief for each role (writer, animator, reviewers).
  - `RULES.md`: the rules for scripts, storyboards and pictures. `REVIEW.md`: the review rubric.
  - `` paragraph`mechanism`({ sources }, check?) ``: the checks of the rules that a program can check. Each paragraph has its sources (each path must be a file) and its mechanism. A text on screen has at most three words and does not repeat the narration. A dashed shape has an attribution text near it. About eight labels on screen at most. The video ends with a recap paragraph. A kit adds its own checks with `check`.

### Patch Changes

- 6a79678: The narrator is aula-voice, in the CLI and in the web app. aula-voice is Kokoro v1.0's British English female voice `bf_emma`, distilled into a small model (approximately 8.4 million parameters) that gives a duration for each token. It runs on aula's engine (aula-tts, in the engine's WebAssembly component), with misaki's British G2P as its text front end. The narration needs only Node: no Python and no native code.

  - The model is the release v0.1.1 of aula-voice, pinned by URL, size and SHA-256. The npm package has no model file. The first command that narrates or times a video downloads the model (approximately 34 MB) into `~/.cache/aula/models/aula-voice/`, checks the SHA-256 of each file, and makes the engine's weight file. `aula web` serves the weight file from this cache. The GitHub Pages build puts it in the site. The model card of the release has the licenses of the model and of its training data, and the attribution.
  - The word times come from the model's own durations. `preview` and `timeline` use these durations as their clock, with no audio. The CLI and the browser run the same model call, so they give the same word times.
  - A cue is spoken in calls of at most 250 tokens (about 15 seconds), cut at its sentences first.
  - The model has no noise input: the same text gives the same audio on every run.

- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
- Updated dependencies [6a79678]
  - @beff/aula@0.1.0
