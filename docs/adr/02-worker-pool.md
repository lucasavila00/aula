# ADR 02: The workers of a page and the isolates of a command

A page has a fixed set of workers, each with one job. A command runs the code of the chapters in several V8 isolates.

## The workers of a page

| Worker | Its job | Where |
| --- | --- | --- |
| `aula-paint` | It loads the saved files, mixes the sound and paints each frame | Each page |
| `aula-bitmaps` | It makes the bitmaps of the pictures (SVG, PNG) of the scenes, one picture at a time | Each page |
| `aula-voice` | It speaks one sentence at a time | Only [a dynamic page](64-a-player-is-dynamic-or-prebuilt.md) |

1. **One copy of the voice model.** The model and its working memory are the largest part of a page that speaks. A second worker would double them. WebAssembly memory never gets smaller, so the page starts the worker one time and keeps it.
2. **The voice takes its next sentence only when it ends one.** The Rust module of the paint worker picks it: the first sentence with no sound from the position of the viewer. So a seek waits for one sentence at most, and no list of old work stays.
3. **The voice worker decides nothing.** It gets the tokens of a sentence and their lengths, and gives the samples.
4. **A bitmap never stops the picture.** One large bitmap can take longer than one refresh of the screen, so the paint worker does not make it. The paint worker decides which one comes next, and a chapter plays only when the paint worker has all its bitmaps.
5. **A worker that stops is an error of the page.** Nothing starts it again.

## The isolates of a command

The background process runs each command ([ADR 67](67-one-aula-process-stays-open.md)). `aula check`, `aula timeline`, `aula preview`, `aula export` and `aula mix` are native code ([`crates/aula-runtime`](../../crates/aula-runtime)): JavaScript does only the steps that run the code of the project. The code of `aula build` is JavaScript, in the first V8 isolate, and the native code does its check and writes its saved files.

The native code gives the steps that run the code of a chapter to other isolates of the same process, each on its own thread. The rest is on native threads: the narration script, the times of the narration and the pictures.

| Part | Where |
| --- | --- |
| The list of the videos, their load, their thumbnails and the rules of their themes (`ProjectStep`) | The first isolate |
| The read of a chapter, its run in order and its drawing (`ChapterStep`) | The other isolates |
| The order of the steps, the narration script, the predicted times, the findings and the output of a check, each request and each download | Native code |

1. **Each step takes data and gives data.** One Rust type describes each step, and TypeScript has the same type. A step is JSON, and so is its result. The bytes of a scene are next to the result. Only a drawing that JavaScript gets is a copy of V8. A step loads its own chapter and no other one, so any isolate can do it. The native code puts the results in the order of the chapters: the output does not depend on the number of isolates.
2. **There is one way.** With one core, one other isolate does all the steps. No option changes the number. It follows the cores, the free memory (in the sandbox, no more than its memory limit) and the steps that wait.
3. **An isolate loads the same modules as the first one**: the isolates of a run share the text of each module ([ADR 16](16-lazy-entries.md)). V8 compiles the engine one time: the isolates share the machine code, and each one has its own engine and its own memory.
4. **An error is data.** The native code gives the first error in the order of the chapters. A chapter that stops its engine stops only that isolate, and the next step gets a new one.
5. **The limits of the sandbox are for all the isolates together**: the memory, and the time of the run. The end of the run ends each isolate.
6. **The other isolates only read.** They read the files of the run: the modules, the pictures and the asset cache. They have no server and no program. What the code of a chapter writes with `console` goes to the output of the command with the result of the step. They get a chapter after the first isolate loaded it, so its types are correct ([ADR 51](51-aula-checks-the-types.md)).
7. **A step has 60 s.** One that takes longer has a loop with no end, and it would keep its core. It ends its command with an error. The time in which a step waits for native work does not count: with many commands, that wait can be long. The first isolate loads the code of each chapter, so it has the limit too: from one wait for other work to the next one, its code has 60 s.
8. **An isolate starts only with free memory.** The memory is measured again before each start, because other commands use it too. With less than 1.4 GB free, the isolates that the command has do the steps. The first one always starts.
9. **The runs of one process share the cores.** Together, their isolates do no more steps at the same time than the computer has cores, and the same is true for the native work (the pictures, the sentences). The next free place goes to the run that has the fewest places, so a check of one chapter does not wait for all of a build with 30 chapters. A step waits for native work and keeps its place, so the two kinds of work have places of their own ([`gate.rs`](../../crates/aula-runtime/src/gate.rs)).
