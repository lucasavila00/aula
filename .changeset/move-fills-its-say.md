---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A move fills its `say`: the engine syncs each move to its `say` by construction (#374).

- A move starts on the first word of its `say` and lasts as long as the `say`. Its parts (each `s.play`, each `s.fadeAll`, each `s.wait()`) share that length equally, each at least 0.5 seconds. In a play, the animations keep their relative lengths.
- A move can have its own length: ``show`note`({ seconds: 3 }, (s) => { … })`` (`MoveOptions`).
- The longer one wins. When the `say` is longer, the picture holds until it ends. When the move is longer, the narration waits: silence goes into the audio, and the next `say` starts when the move ends. A wait of 1 second or more is a warning at the move: "the narration waits 2.1 s for this move". `aula preview` prints it, and the page shows it.
- In a move, `s.play(…, { runTime })` and `s.wait(seconds)` are errors. Outside a move (the card), Manim's run times hold as before.
- A `say` has at most one `show`.
- The LATE warning, the move-spacing warning and the overrun error are removed: they cannot happen.
- `aula check` needs no narration. `checkChapter` runs the moves in order with no clock, and the checks look at the picture after each play. A brief text is now a text that leaves in the move that shows it. The check line no longer gives the length of the narration. The text rules (`check` of `@beff/aula/text`) take only the text.
- `renderChapter` gives `waits` (the silences of the narration) and `narration` (the narration on the clock of the picture). `aula timeline`, `aula preview`, `aula export` and the page use them.
