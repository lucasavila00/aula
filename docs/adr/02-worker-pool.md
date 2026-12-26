# ADR 02: The workers of a page and the isolates of a command

A page has a fixed set of workers, each with one job. A command does the work on the chapters in several V8 isolates.

## The workers of a page

| Worker | Its job | Where |
| --- | --- | --- |
| `aula-paint` | It loads the saved files, mixes the sound and paints each frame | Each page |
| `aula-voice` | It speaks one sentence at a time | Only [a dynamic page](64-a-player-is-dynamic-or-prebuilt.md) |

1. **One copy of the voice model.** The model and its working memory are the largest part of a page that speaks. A second worker would double them. WebAssembly memory never gets smaller, so the page starts the worker one time and keeps it.
2. **The voice takes its next sentence only when it ends one.** The Rust module of the paint worker picks it: the first sentence with no sound from the position of the viewer. So a seek waits for one sentence at most, and no list of old work stays.
3. **The voice worker decides nothing.** It gets the tokens of a sentence and their lengths, and gives the samples.
4. **A worker that stops is an error of the page.** Nothing starts it again.

## The isolates of a command

A command (`aula check`, `timeline`, `preview`, `export` and `build`) runs in one V8 isolate of the background process ([ADR 67](67-one-aula-process-stays-open.md)). It gives the work on each chapter to other isolates of the same process, each on its own thread. Native threads draw the pictures ([`crates/aula-runtime`](../../crates/aula-runtime)).

| Part | Where |
| --- | --- |
| The bundle, the types, the thumbnails, the narration script, the findings of a video, the output, each request and each download | The first isolate |
| The read of a chapter, its run in order, its predicted times and its drawing (`ChapterWork`) | The other isolates |

1. **Each step takes data and gives data.** V8 copies the values, as `structuredClone`. A step needs no other chapter, so any isolate can do it. The first isolate puts the results in the order of the chapters: the output does not depend on the number of isolates.
2. **There is one way.** With one core, one other isolate does all the steps. No option changes the number. It follows the cores, the free memory (in the sandbox, no more than its memory limit) and the steps that wait.
3. **An isolate loads the same modules as the first one**, from the files of the bundle on the disk. V8 compiles the engine one time: the isolates share the machine code, and each one has its own engine and its own memory.
4. **An error is data.** The first isolate reports the first error in the order of the chapters. A chapter that stops its engine stops only that isolate, and the next step gets a new one.
5. **The limits of the sandbox are for all the isolates together**: the memory, and the time of the run. The end of the run ends each isolate.
6. **The other isolates only read, and keep files in the asset cache.** They read the files of the run: the bundle, the pictures and the asset cache. They have no server and no program. What the code of a chapter writes with `console` goes to the first isolate with the result of the step. They get a chapter after the first isolate loaded it, so its types are correct ([ADR 51](51-aula-checks-the-types.md)).
7. **A step has 60 s.** One that takes longer has a loop with no end, and it would keep its core. It ends its command with an error. The time in which a step waits for native work does not count: with many commands, that wait can be long. The first isolate loads the code of each chapter, so it has the limit too: from one wait for other work to the next one, its code has 60 s.
8. **An isolate starts only with free memory.** The memory is measured again before each start, because other commands use it too. With less than 1.4 GB free, the isolates that the command has do the steps. The first one always starts.
9. **The runs of one process share the cores.** Together, their isolates do no more steps at the same time than the computer has cores, and the same is true for the native work (the pictures, the sentences, the bundle). The next free place goes to the run that has the fewest places, so a check of one chapter does not wait for all of a build with 30 chapters. A step waits for native work and keeps its place, so the two kinds of work have places of their own ([`gate.rs`](../../crates/aula-runtime/src/gate.rs)).
10. **The background processes of one user share the cores too**, those of other builds of aula also. There is one lock file for each core ([below](#the-lock-files)).

### The lock files

They are in the folder of [the socket](67-one-aula-process-stays-open.md#the-socket). They are empty, and nobody removes them. The system releases the locks of a process that ends or is killed, so no place is lost ([`slots.rs`](../../crates/aula-runtime/src/slots.rs)).

| File | What it is |
| --- | --- |
| `step-<n>.lock` | One for each core: a step of a chapter |
| `job-<n>.lock` | One for each core: a piece of native work |
| `step.queue`, `job.queue` | A process has its lock while it looks for a free place |
| `step.next`, `job.next` | The process that waits for the queue has its lock. A process that comes back to the queue does not pass it |

A process has one place in each queue, and asks for the next place when it got one. So the processes take turns: a check of one chapter does not wait for all of the builds of other processes. Rule 9 then gives the place to a run of the process.

These do not take part, and use only rule 9: `aula narrate`, and a command with `--isolation process` or `sandbox`. Ctrl+Z stops such a process, and it would keep its places.
