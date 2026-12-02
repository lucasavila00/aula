---
"@beff/aula": minor
---

A project is a folder with `index.ts`. Its default export is `defineProject({ title, storyboard, chapters, theme?, card? })`. The folder also has the chapter modules and the other files of the project. A project imports only the files of its folder and packages, such as its kit.

A chapter module default-exports `defineChapter({ heading, metaphor, rows })`. `rows` returns a flat list of rows:

- `paragraph(notes?, check?)` starts a paragraph. A kit adds its own checks with `check`.
- ``say`text` `` is the next words of the narration.
- ``show`note``25%`((s) => { … })`` is a move: Manim code that runs on the words of the `say` above it. The second template is its timing: a share of the `say` (`` `25%` ``) or seconds (`` `3s` ``). Every move gives its timing.
- ``show`note``25%` `` with no function is an open move. `aula check` counts it.

The text of each row is a tagged template on the line of its call, so `grep` gives the script, and each finding has a `file:line:col` address. aula reads the text and the notes without the animation code. It runs a move only when it draws, and it runs each move one time, as Manim's `construct()`.

The engine sets the length of each move from its timing: the parts of a move (each `s.play`, `s.wait` and `s.fadeAll`) share it in proportion to their Manim lengths. When a move needs more time than its `say`, the narration waits for it.

`m.card` draws the title card, the chapter cards and the docked heading, and `m.theme` is the default theme. A project can give its own `card` and `theme`.
