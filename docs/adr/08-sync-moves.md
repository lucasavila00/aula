# ADR 08: The function of a move is synchronous

## Context

The order pass runs the moves of each chapter on the main thread. An async move, ``show`…`(async (s) => { await s.play(…) })``, was the other option: it would let the event loop run at each play.

## Decision

1. **A move is a synchronous function, as Manim's `construct` is.** `s.play` and `s.wait` return nothing. A move, an updater, `alwaysRedraw` and a check are all plain functions. There is one way to write a move.
2. **The engine yields, not the move.** The check yields before each chapter (`pause()`).

## Rejected options

- **An async move (`await s.play`):** a forgotten `await` type-checks, and the engine cannot find it on the last play of a move or of a kit helper. Updaters, `alwaysRedraw` and the checks stay synchronous, so an author must know which callback may `await`. Manim's `self.play` is synchronous.
- **A generator move (`yield s.play(…)`):** the same API change, in a form that is less known.

## Consequences

Chapters, kits and examples keep the Manim form: `s.play(…)` with no `await`. A long first-use cost inside one move (the first `m.Code`) blocks the main thread, and no yield splits it: make that cost smaller in the engine. The build worker of the player answers its messages after the chapter that it runs.
