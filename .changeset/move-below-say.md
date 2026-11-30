---
"@beff/lonim": minor
---

A `show` between `paragraph()` and the first `say` of that paragraph is an error: a move starts on the first word of the `say` above it, so put the `show` below the first `say`. `check`, `lint` and `render` stop on it. A move's `say` in the chapter text is an index, not an option. The estimated narration adds the same pauses as the narration (1.7 s after the title, 1.1 s after a heading, 0.25 s after a paragraph), so opening moves are not late on estimated times.
