---
"@beff/lonim": minor
"@beff/lonim-narration": minor
---

A `show` between `paragraph()` and the first `say` of that paragraph is an error: a move starts on the first word of the `say` above it, so put the `show` below the first `say`. `check`, `lint` and `render` stop on it. A move's `say` in the chapter text is an index, not an option.

Each cue of the narration script gives its silences (`lead_in` and `pause`). The narration and the estimate both use them, so the estimate adds the same pauses as the narration (1.7 s after the title, 1.1 s after a heading, 0.25 s after a paragraph) and opening moves are not late on estimated times. `narrateCues` has no `final` parameter: the last cue of the script has no pause.
