# @beff/aula

## 0.1.0

### Minor Changes

- 6a79678: The first release of aula on npm. aula is the tool that a coding agent uses to make narrated explainer videos. There are three packages, and they always have the same version:

  - `@beff/aula`: the engine. Chapters and kits import it.
  - `@beff/aula-cli`: the `aula` command. It is one bundle, with the narration, the project bundler and the web app.
  - `@beff/aula-method`: the method. `SKILL.md` has the production steps, `RULES.md` the rules, `REVIEW.md` the review rubric, and `paragraph` the checks of the rules that a program can check.

  The packages need Node 24. They have no native dependency and no install script. Refer to [Getting started](https://github.com/lucasavila00/aula/blob/main/docs/agents/getting-started.md).

- 6a79678: `aula check <folder> [<chapter> ...]` runs every check that draws no frames. It needs no narration. Errors make the exit code 1. Warnings do not change it.

  - The text rules of the engine: for example, a `show` must come after the first `say` of its paragraph.
  - The picture checks of the engine, after each play: text that overlaps text, an arrow that crosses text, text that is too small or out of the frame, a text that leaves too soon, and two animations of one play that change the same object.
  - The paragraph checks of the kit run one time, with what was on screen at each instant (`p.screen`). A check can ask if a path is a file (`chapter.exists`).
  - A chapter that does not load is an error of that chapter. `check` still checks the other chapters.
  - With chapter names, `check` prints only the findings of those chapters, and one line with the count of the others.

- 6a79678: The engine is a Rust WebAssembly component, in `@beff/aula`. It runs the same in Node and in the browser.

  - It loads on its first use. An import of `@beff/aula` does no async work. Call `await loadEngine()` of `@beff/aula/run` before you call the engine directly, for example in a Vitest setup file.
  - `@beff/aula/text` has the text functions: the narration script, the estimated narration, the timeline and `phonemize`. The text front end is misaki's British G2P, with eSpeak NG 1.52.0 for the words that misaki's dictionaries do not have. eSpeak NG is GPL-3.0-or-later: its license is in `dist/licenses/`.
  - `tts` of `@beff/aula/run` is the narrator's inference engine (`crates/aula-tts`): the aula-voice model, loaded from its weight file, with `speak`, `durations` and `encode`.
  - A chapter is drawn as a Lottie file at 15 frames per second.
  - Errors and warnings are messages that say what is wrong and how to fix it, with a `file:line:col`, the source line, the kit frames and a hint. They have no codes. `@beff/aula/errors` has `AulaError` and the type `Either`.

- 6a79678: The animation API is Manim CE 0.22.1 in camelCase, on the namespace `m` (`m.Circle`, `m.FadeIn`, `m.UP`). It has Manim CE's arguments and defaults:

  - The mobjects: shapes and geometry, arrows and tips, boolean shapes, text (`m.Text`, `m.MarkupText`, `m.Paragraph`, `m.BulletedList`), tables and matrices, braces, numbers, graphs and networks, vector fields, point clouds and `m.ManimBanner`.
  - `m.MathTex`, `m.Tex` and `m.TransformMatchingTex`. MathJax draws the LaTeX in Node and in the browser, with no TeX installation.
  - `m.Code`: source code with syntax highlighting (bat's grammars and themes, in the font JetBrains Mono).
  - The coordinate systems: `m.NumberLine`, `m.Axes`, `m.NumberPlane`, `m.ComplexPlane`, `m.PolarPlane`, `m.BarChart`.
  - All of Manim CE's animations, the updaters, the rate functions, the colours and the constants.
  - The methods of `Mobject`, `VMobject` and `Scene`. A node of the picture has one `m.Mobject`, so `===` compares nodes, and `group[i]` is a submobject.

  The frames match Manim's pixels within a small delta. `docs/agents/api.md` lists the Manim CE names that are out of scope, with the reason for each, and a test compares `m` with the list of Manim CE's public names.

- 6a79678: A project is a folder with `index.ts`. Its default export is `defineProject({ title, storyboard, chapters, theme?, card? })`. The folder also has the chapter modules and the other files of the project. A project imports only the files of its folder and packages, such as its kit.

  A chapter module default-exports `defineChapter({ heading, metaphor, rows })`. `rows` returns a flat list of rows:

  - `paragraph(notes?, check?)` starts a paragraph. A kit adds its own checks with `check`.
  - `` say`text`  `` is the next words of the narration.
  - `` show`note ``25%` ((s) => { … })`` is a move: Manim code that runs on the words of the  `say`above it. The second template is its timing: a share of the`say` (`` `25%` ``) or seconds (`` `3s` ``). Every move gives its timing.
  - `` show`note ``25%` `` with no function is an open move. `aula check` counts it.

  The text of each row is a tagged template on the line of its call, so `grep` gives the script, and each finding has a `file:line:col` address. aula reads the text and the notes without the animation code. It runs a move only when it draws, and it runs each move one time, as Manim's `construct()`.

  The engine sets the length of each move from its timing: the parts of a move (each `s.play`, `s.wait` and `s.fadeAll`) share it in proportion to their Manim lengths. When a move needs more time than its `say`, the narration waits for it.

  `m.card` draws the title card, the chapter cards and the docked heading, and `m.theme` is the default theme. A project can give its own `card` and `theme`.
