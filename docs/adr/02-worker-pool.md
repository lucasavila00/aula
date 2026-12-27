# ADR 02: The workers of a page and the isolates of a command

## A page has a fixed set of workers

One worker loads the files, mixes the sound and paints. One makes the bitmaps of the pictures in the scenes. One speaks, only on [a dynamic page](64-a-player-is-dynamic-or-prebuilt.md).

- **A page has one copy of the voice model.**
- **The voice takes its next sentence only when it ends one.** So a seek waits for one sentence at most, and no list of old work stays.
- **The voice worker decides nothing.**
- **The paint worker makes no bitmap for a video that plays**, because a large one can stop the picture.
- **A worker that stops is an error of the page.** Nothing starts it again.

## A command runs the chapters in isolates

The native code of a command gives the steps that run the code of a chapter to more than one V8 isolate ([the runtime](../../crates/aula-runtime/README.md)).

- **A step takes data and gives data.** The output does not depend on the number of isolates.
- **There is one way, also with one core.** No option gives the number of isolates: it follows the cores and the free memory.
- **An error is data.** The command shows the first error in the order of the chapters. A chapter that stops its engine stops only its isolate.
- **A step has a time limit.**
- **The runs of one process share the cores.** The next free place goes to the run that has the fewest.
