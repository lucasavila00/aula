# ADR 02: Worker pool

The page of a video has one pool of Web Workers. It speaks the sentences, builds the video and draws frames while the video plays. The commands have no pool: they run in one isolate, and native threads draw their pictures ([`crates/aula-build`](../../crates/aula-build)).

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
