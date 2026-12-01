---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

Write the function of a move as Manim code (#398). The engine multiplies all the times of a move by one factor, so that the move has the length that its timing states (`` `25%` `` or `` `3s` ``). Each part has its Manim length: the `runTime` of a play, or the run time of its longest animation; the seconds of a wait (`s.wait()` is 1); 1 for `s.fadeAll()`. The parts split the length of the move in proportion to their Manim lengths, not equally. A part below 0.5 seconds takes 0.5 seconds, and the other parts share the rest in proportion. When the parts at 0.5 seconds each are longer than the move, each takes 0.5 seconds and the narration waits, as before.

`s.play(…, { runTime })` and `s.wait(seconds)` in a move are no longer errors. A `runTime` or seconds that are not a number above 0 are an error at the line of the call: `s.play: runTime must be a number above 0`, `s.wait: duration must be a number above 0`.

The slow-play warning is now a warning at the move: `this move runs 4.5 s, 4.5 times its 1.0 s in Manim: it moves slowly`. It compares the length of the move with its Manim length.
