# ADR 02: Worker pools

The page of a video has one pool of Web Workers. It speaks the sentences, builds the video and draws frames while the video plays. The commands do the work on the chapters in several V8 isolates. That is [another pool](#the-isolates-of-a-command). The next sections are about the page.

## Dispatch

1. **One queue.** A task names a module, an exported function and one argument. The pool dispatches the first waiting task that has a compatible idle worker. A busy dedicated worker therefore blocks only its own tasks. The caller keeps the results in order.
2. **The core has no platform in it.** The [pool](../../packages/aula-project/src/pool.ts) owns the queue, worker state, protocol and scheduling rules. The [browser transport](../../packages/aula-player/src/pool/pool-browser.ts) gives it Web Workers.
3. **A task never waits for another task on the pool.** Otherwise all workers could wait at once. Only the page has a pool. Task capabilities exclude the pool. Calling `run` in a worker fails with `task-in-task`. The page splits work into tasks, such as one sentence.

## Shared workers

Start workers for waiting tasks up to the pool limit. The [player build](06-player-buffer.md) controls how much work it submits. A worker loads a module on demand. Prefer an idle worker that has already run that module to avoid loading another copy.

The [page](../../packages/aula-player/src/pool/page-pool.ts) allows one or two shared workers. It reserves a logical CPU for the page and budgets half the reported device memory when available.

Keep idle workers.

## Dedicated workers

Tasks with the same affinity run in order on one dedicated worker. It keeps its state, takes no other tasks, and is exempt from the shared worker count. The player keeps the build on one worker and the canvas on another. A canvas cannot move between workers. The page speaks the sentences of the Phonon voices on [one or two more](../../packages/aula-player/src/narrator/live-voices.ts): each one has a copy of the model, and the first one can itself use several threads.

## Data and failures

The page compiles the engine modules once and sends them to workers. An isolated page can share read-only input bytes through `SharedArrayBuffer`. Each engine still copies the data into its own WebAssembly memory.

A task error fails that task and leaves the worker available. A worker that stops during a task fails that task. The next task can start a replacement. A startup failure fails the pool because a replacement would face the same problem.

## The isolates of a command

A command (`aula check`, `timeline`, `preview`, `export` and `build`) runs in one V8 isolate. It gives the work on each chapter to other isolates of the same process, each on its own thread. Native threads draw the pictures ([`crates/aula-build`](../../crates/aula-build)).

| Part | Where |
| --- | --- |
| The bundle, the types, the thumbnails, the narration script, the findings of a video, the output, each request and each download | The first isolate |
| The read of a chapter, its run in order, its predicted times and its drawing (`ChapterWork`) | The other isolates |

1. **Each step takes data and gives data.** V8 copies the values, as `structuredClone`. A step needs no other chapter, so any isolate can do it. The first isolate puts the results in the order of the chapters: the output does not depend on the number of isolates.
2. **There is one way.** With one core, one other isolate does all the steps. No option changes the number. It follows the cores, the free memory and the steps that wait.
3. **An isolate loads the same modules as the first one**, from the files of the bundle on the disk. V8 compiles the engine one time: the isolates share the machine code, and each one has its own engine and its own memory.
4. **An error is data.** The first isolate reports the first error in the order of the chapters. A chapter that stops its engine stops only that isolate, and the next step gets a new one.
5. **The limits of a server are for all the isolates together**: the memory, and the time of the run. An isolate over a limit ends the run. The end of the run ends each isolate.
6. **The other isolates can do less.** They have the files of the run, for the pictures and the asset cache. They have no server, no program and no output: what the code of a chapter writes with `console` goes to the first isolate.
