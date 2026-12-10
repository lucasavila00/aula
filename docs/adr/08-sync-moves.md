# ADR 08: The function of a move is synchronous

## Context

The order pass runs the moves of each chapter on the main thread. While it runs, the main thread cannot answer the narrator workers: a worker that ends a cue waits for its next cue. [#1178](https://github.com/lucasavila00/aula/pull/1178) lets the event loop run before each chapter (`pause()`). An async move, ``show`…`(async (s) => { await s.play(…) })``, would let it run at each play ([#1182](https://github.com/lucasavila00/aula/issues/1182)).

Measured on the real videos, cold, as in one CLI command (milliseconds):

| Project | Order pass | Longest chapter | Longest move | Longest code between two plays |
|---|---|---|---|---|
| 01 | 401–476 | 97–111 | 10.6–13.7 | 9.6–12.6 |
| 02 | 708–772 | 335–379 | 288–327 | 288–327 |
| 03 | 412–446 | 58–63 | 3.8–5.3 | 2.5–3.1 |

`aula check` of project 01 takes 8.1 s. Most of the time of a chapter is not in its moves (the rows, the text pass, the card, the paragraph checks). The long move of project 02 is the first `m.Code` of the process, before its one play of 2 ms. In the player, the build runs in a worker of its own, so the page does not wait for it. Its longest move of project 01 is one play of 131 ms.

## Decision

1. **A move is a synchronous function, as Manim's `construct` is.** `s.play` and `s.wait` return nothing. A move, an updater, `alwaysRedraw` and a check are all plain functions. There is one way to write a move.

2. **The engine yields, not the move.** The rows are data, and the engine runs the moves in its own loop. The order pass yields between chapters ([#1178](https://github.com/lucasavila00/aula/pull/1178)). When a chapter of a real video blocks the main thread for more than 200 ms, and its time is spread over its moves, the engine also yields between moves ([#1185](https://github.com/lucasavila00/aula/issues/1185)). The 200 ms only says when to make this change. The yield itself does not depend on time: the engine yields after each move, always, so it yields at the same places on each machine and a test can check it with a fake `pause`. It then runs one order pass at a time in a process, because the state of a run is in the engine's module values.

3. **No yield inside a move.** At most 14 ms runs between two plays in projects 01 and 03. A yield there gains about 1 ms over a yield between moves.

## Rejected options

- **An async move (`await s.play`):** it gains about 1 ms over a yield between moves. A forgotten `await` type-checks, and the engine cannot find it on the last play of a move or of a kit helper. Updaters, `alwaysRedraw` and the checks stay synchronous, so an author must know which callback may `await`. Manim's `self.play` is synchronous ([#1133](https://github.com/lucasavila00/aula/issues/1133)).
- **A generator move (`yield s.play(…)`):** the same API change, in a form that is less known.
- **A yield between moves now:** in project 01 it cuts the longest wait from 111 ms to 14 ms, in an order pass of 0.45 s. It needs one order pass at a time, because a series check runs its videos together in one process.

## Consequences

Chapters, kits and examples keep the Manim form: `s.play(…)` with no `await`. A long first-use cost inside one move (the first `m.Code`) blocks the main thread, and no yield splits it: make that cost smaller in the engine. The build worker of the player answers its messages after the chapter that it runs.
