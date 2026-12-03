# @beff/aula-method

## 0.1.1

### Patch Changes

- 04d359c: The estimate of the narration length is now 16.7 characters a second, the rate of the aula-voice narrator. Before, it was 17.4, the rate of Kokoro. The web app uses the estimate for the length of a chapter until the chapter is narrated.

  The docs say what the code does: the web app keeps no narration after an edit, `aula tokens` downloads nothing and uses misaki's G2P, and the skill says that `aula web` builds the video again when a file changes.

- 3093640: A playlist: the folder names set the order of the videos, and the web app numbers them.

  - A folder name can start with an order prefix: digits and a hyphen (`01-`, `20-`). The videos are sorted by the number of the prefix, then by the name. A folder with no prefix comes last, in name order.
  - The prefix is not part of the name of the project: `01-from-request-to-video/` is `from-request-to-video`, in `aula check`, in the web app and in the zip name. Two projects with the same name are an error that names the two folders.
  - A folder with no `index.ts` whose subfolders have `index.ts` is a section. The web app shows its name as a heading above its videos. The search goes one level deep, and it skips `node_modules` and the folders whose name starts with `.`.
  - The list of videos is numbered: "1. From Request to Video". At the end of a video, a "Next" button chooses the next video. It does not start alone.
  - A folder that has `index.ts` is one project. The web app no longer lists the projects of its subfolders.
  - SKILL.md tells agents to give a video of a set the next free order prefix, and not to write a number in the title.

- Updated dependencies [b9aea98]
- Updated dependencies [04d359c]
- Updated dependencies [7b585b9]
- Updated dependencies [ed68588]
- Updated dependencies [a193868]
- Updated dependencies [ee2d6a5]
- Updated dependencies [e5cb8dc]
- Updated dependencies [db72c7a]
- Updated dependencies [08f5f7d]
  - @beff/aula@0.1.1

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
