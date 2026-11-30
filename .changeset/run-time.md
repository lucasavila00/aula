---
"@beff/aula": minor
---

Add Manim CE's per-animation `runTime`: an option of each animation, also inside `AnimationGroup`, `LaggedStart` and `Succession`, and `m.Wait(runTime)`, an animation that changes nothing, for a pause in a `Succession`.

As in Manim CE, a group plays each animation for its own run time: an `AnimationGroup` is as long as its longest animation, `LaggedStart` starts each animation when the one before it is `lagRatio` done, and `Succession` plays them one after another. A `runTime` on a group stretches the whole group. `s.play(..., { runTime })` sets the run time of every animation of the play, as Manim's `run_time` does. Without it, the play ends when its longest animation ends.

A group with no run time in an `s.play` with no `runTime` now plays for its own length, as in Manim CE, not for 1 second. For example, `s.play(m.Succession(a, b, c))` now plays for 3 seconds. Give `{ runTime: 1 }` to keep the old time.
