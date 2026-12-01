---
"@beff/aula": patch
---

The updaters get Manim's time steps. The step before frame `k` of a play or a wait is `(k + 1) / fps - k / fps`, with each time `i * (1 / fps)`, as Manim's clock. Before, each step was `1 / fps`, and a sum of them drifts: 15 steps of `1 / 15` are 0.9999999999999999. So `m.cycleAnimation` held the end of the cycle for one frame, where Manim wraps back to the start.
