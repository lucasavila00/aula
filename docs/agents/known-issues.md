# Known issues

Open limits that we keep. Do not report them again. If one causes a real problem, open a new issue that links to the old one.

| Limit | Issue |
| --- | --- |
| aula-voice-tts runs on one thread (30× real time is enough). | #366 |
| aula does not stop chapter code that uses `Math.random()`, `Date` or outside state. | #414 |
| Without JSPI, jco's glue makes the engine load slow. `packages/aula-engine/src/load.ts` has a workaround; remove it when jco ships the fix. | bytecodealliance/jco#2630 |
| Playwright's WebKit on Linux sometimes freezes during playback. Re-run the job. Remove this row when Playwright ships WebKit r2411. | #1565 |
| Each pool worker holds its own G2P data and voice weights: the component model has no shared memory. | #948 |
| `left()`, `right()`, `top()`, `bottom()` and `bounds()` are not in Manim, but stay. | #1129 |
| A `BulletedList` item's tex string has no trailing `\\`, so `getPartByTex("Item 1")` finds it. | #1161 |

The other differences from Manim CE are in [API](api.md#differences-from-manim-ce).
