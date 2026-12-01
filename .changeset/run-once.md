---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

Each move runs once, as Manim's `construct()` (#403). aula no longer runs a move first to count its parts. It records each part on a tape at the longest length that the part can get, and compresses the part to its final length when the move ends. The Lottie file then has keyframes between whole frames in the parts that are compressed. velato and lottie-web play them.

Updaters with `dt` run on the real clock in a move: they run after the move, on its final frames, with real seconds, so their speed is the same in the move and in the hold after it. From the first part of a move, the move code does not read or change their object: a read is an error at its line, and an animation or a fade of it is an error at the play. `addUpdater(f, { clock: "move" })` puts an updater on the clock of the move. `TracedPath`, `AnimatedBoundary` and `ChangeSpeed.addUpdater` use the clock of the move. In a move, `s.time` is the clock of the move: its start plus the Manim seconds of its parts so far.

The engine API: `Options.parts`, `Chapter::parts` and the `parts` argument of the WIT `render` are removed. `Chapter::closed` and the WIT `closed` give the objects that the move does not read. `FrameSink::frame` takes the output frame (none on the tape) and the leaves on the real clock, and `FrameSink` has `retime` and `real`. The WIT `add-updater` of a mobject takes `real`.
