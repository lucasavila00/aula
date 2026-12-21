# ADR 02: Worker pool

The CLI and the player each use one pool. Both narrate cues. The CLI also renders chapters, and the player builds the video and draws frames while it plays.

## Dispatch

1. **One queue per pool.** A task names a module, an exported function and one argument. The pool dispatches the first waiting task that has a compatible idle worker. A busy dedicated worker therefore blocks only its own tasks. The caller keeps the results in order.
2. **One core for both platforms.** The [pool](../../packages/aula-project/src/pool.ts) owns the queue, worker state, protocol and scheduling rules. The [Node transport](../../packages/aula-cli/src/pool-node.ts) uses worker threads. The [browser transport](../../packages/aula-player/src/pool/pool-browser.ts) uses Web Workers.
3. **A task never waits for another task on the pool.** Otherwise all workers could wait at once. Only the main thread has a pool. Task capabilities exclude the pool and the thread capability. Calling `run` in a worker fails with `task-in-task`. The main thread splits work into tasks such as one cue or one chapter render. In the player the page dispatches the cues that the build needs.

## Shared workers

Start workers for waiting tasks up to the pool limit. The [player build](06-player-buffer.md) controls how much work it submits. A worker loads a module on demand. Prefer an idle worker that has already run that module to avoid loading another copy.

- The CLI runs at low priority to keep the desktop responsive. It limits the pool by physical cores and memory. It checks free memory again before starting workers and reserves 1 GiB for other work. With a task waiting and no room for even one worker, it checks every 5 seconds for up to 60 seconds before reporting an error.
- The [page](../../packages/aula-player/src/pool/page-pool.ts) allows one or two shared workers. It reserves a logical CPU for the page and budgets half the reported device memory when available. Phonon also limits concurrent cues because its first worker can itself use several threads.

Keep idle workers. Terminate a shared worker that reaches its memory limit after a task. WebAssembly memory can grow during use and only the end of the worker frees it.

## Dedicated workers

Tasks with the same affinity run in order on one dedicated worker. It keeps its state, takes no other tasks, and is exempt from the shared worker count and memory recycling.

- The [CLI](../../packages/aula-cli/src/aula-voice.ts) prepares the default voice and predicts cue times on one worker per language. Tasks that produce sound can run in parallel on shared workers.
- The player keeps the build on one worker and the canvas on another. A canvas cannot move between workers.

## Data and failures

The main thread compiles the engine modules once and sends them to workers. An isolated browser page can share read-only input bytes through `SharedArrayBuffer`. Each engine still copies the data into its own WebAssembly memory.

A task error fails that task and leaves the worker available. A worker that stops during a task fails that task. The next task can start a replacement. A startup failure fails the pool because a replacement would face the same problem.
