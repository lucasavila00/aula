# ADR 08: The authoring API is synchronous

`m.*`, `s.play`, `s.wait`, the updaters and the checks run at once, as in Manim. `s.play` and `s.wait` return nothing. So a missing `await` in a move or in a helper cannot change the order.

## The one global

Synchronous code cannot wait for the engine, and the code of a video has [no capabilities](19-capabilities-are-io.md). So the authoring API reads the engine from a global: the open run.

- The global is private to `@beff/aula`. Only the authoring API and the code that runs a chapter read it.
- [`videoRun(capabilities)`](../../packages/aula/src/run-engine.ts) is the one way to open a run. A second engine in an open run is an error.
- All other code gets the engine from its capabilities. No function takes the engine as a parameter.
- An authoring call outside a run is an error. So a module makes no Mobject at its top level.
