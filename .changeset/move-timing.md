---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Each move states its timing: a share of its `say`, or seconds (#397). Since #374 a move filled its whole `say`, so a fade of 0.8 seconds on a line of 6 seconds took 6 seconds.

- The timing is a second template right after the note, on every `show`: ``show`note``25%`((s) => { … })``, ``show`note``3s`((s) => { … })``, the open move ``show`note``25%` `` and the hold ``show`note``25%`(() => {})``.
- `` `N%` `` is a share of the `say` (0 < N ≤ 100). It scales with the speed of the narration. `` `25%` `` is the usual value: the animation is quick, then the picture holds until the `say` ends. `` `100%` `` fills the `say`, as before.
- `` `Ns` `` is exact seconds (N > 0). Use it only when a share does not fit.
- There is no default. ``show`note` `` with no timing is a type error (`Untimed` is not a `Row`), and aula stops at its line: "show: the move has no timing". Other text is an error at the row: "show: `fast` is not a timing". `MoveOptions` and ``show`note`({ seconds: 3 }, …)`` are removed.
- The parts of a move (each `s.play`, `s.fadeAll` and `s.wait()`) split its length equally, each at least 0.5 seconds. When the parts need more than the `say`, the narration waits, as before.
- A new polish warning: "this play runs 4.5 s, 4.5 times the 1.0 s of its animations: it moves slowly". `aula preview` prints it, and the page shows it.
- `aula timeline` prints the timing of each move after its note.
- The skill, RULES.md and the docs give the timing, and the videos in `projects/` were retuned on their motion sheets.
