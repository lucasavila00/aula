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
- **There is one way, also with one core.** No option gives the number of isolates: it follows the cores and the memory.
- **An error is data.** The command shows the first error in the order of the chapters, also for its native work. A chapter that stops its engine stops only its isolate.
- **A step has a time limit.**
- **The runs of one process share the cores and the memory.** One queue ([`cached-jobs`](../../crates/cached-jobs/README.md)) starts all their work: the steps, the voice, the pictures and `ffmpeg`. Work starts when the estimate of its memory fits, and 1 GB stays free. The next piece is that of the run that has the fewest.
- **In a command, the checks start first, then the work nearest to the end of a file.** So few pictures wait in memory. The order in which work starts changes no file and no text.
- **`aula check`, `aula build` and `aula build-cloud` have one path.** They differ only in the folder of the files and in what they write at the end.
- **A piece of work awaits only what it takes.** A command is one future, and a piece that waits has no place. The end of the command drops the future.
- **A run with no work that runs does not wait for the end of other work.** So a check is fast during an export.
- **Large work waits, and always gets its turn.** Small work can start in its place, but not without end.
