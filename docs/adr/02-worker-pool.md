# ADR 02: Worker pool

## Context

aula does slow work in parallel: it narrates cues, renders chapters, and in the web player it builds the video and draws its frames. A worker that narrates holds the engine, the G2P data and the model. WebAssembly memory does not get smaller while its worker lives. The CLI runs in Node. The player runs in a browser page.

## Decision

1. **One pool for each process, for any task.** A task names a module and an exported function, and gives one argument. All tasks share one queue, first in, first out. The caller keeps the order of its results.

2. **One core, and a transport for each platform.** The core (`aula-project`) has the queue, the state of each worker, the growth rule, the protocol and the rules on errors. It imports no platform. A transport only starts a worker and carries its messages. Node uses worker threads. The browser uses Web Workers. The core also owns the three policies that the transports share (`pool.ts`): the memory of one worker (`WORKER_MEMORY`), the loop of one task at a time with its shutdown (`serveTasks`), and the sizes (`physicalCores`, `browserSize`, `phononWorkers`). A transport reads its platform's values (`/proc/cpuinfo`, `navigator`) and gives its workers and its effects. So the two platforms have the same behavior, and the tests of the core cover both.

3. **A task never waits for a task.** A worker that waits holds its CPU, and when all workers wait, the pool stops. So only the main thread has a pool (`Pool`, a branded type): the CLI and the page each make it from their `thread` capability and keep it in `runStorage` (`getPoolMemoized`, `page-pool.ts`). A task function gets a capability set with no thread and no pool, and the types refuse a task that asks for more. At run time, `run` in a worker throws `task-in-task`. When work needs many tasks, the main thread splits it and joins the results. One coordinator dispatches every task: the main process of the CLI, or the page of the player, owns the one queue, and only it calls `run`. A task is one small unit: one cue, or one chapter render. A worker never runs a queue of work: no loop over cues, chapters or videos. A big task holds its worker until its last part, and it does not let the pool grow (rule 4). So a series check runs the check of each video in the main process, and each cue of each video is a task.

4. **Grow on counts only, never shrink.** A task that waits is needed now, so the pool starts a worker for each task that waits, up to its size ([#1171](https://github.com/lucasavila00/aula/issues/1171)). It is the rule of the player's build (`workersNeeded`, [ADR 06](06-player-buffer.md)) with one due that is needed now. A caller that does not need all its work now puts in the pool only the tasks that it needs now: the player's build does. Counts are the same on every machine. Estimates of time are not. The pool never stops a worker to get smaller. A command that will narrate starts one worker at once (`warm`), so that the load of the narrator overlaps the other work of the command.

5. **Size by physical cores and memory.** The pool has at most one worker for each physical core, because the second thread of a core adds little to this work. It also has no more workers than the free memory holds. There is always at least one worker. In the CLI, the pool reads the free memory again before it starts workers, and starts a worker only when 1 GB stays free after it ([#1221](https://github.com/lucasavila00/aula/issues/1221)). It reads it again when a task or a worker ends, so it grows when other programs end. With no worker and no room, the command waits up to 60 s for memory, with a line every 5 s, and then stops with an error: a longer wait could last forever. Other programs, and other `aula` commands, take memory while a command runs: a reading at the start only would let each command plan the whole machine. The CLI also runs at nice 10, so the desktop stays responsive. The browser has no free-memory reading, and it gives the page a fair share of the CPU.

6. **Load each part lazily, by task kind.** A worker loads the parts of a kind of task (the engine and the model, or the renderer) on its first task of that kind, and keeps them. The pool gives a task to an idle worker that already ran its kind. So a part loads on few workers.

7. **Recycle by terminate.** When the memory of a worker is too high after a task, the pool stops it. A new worker starts when a task waits. Only the end of a worker frees its WebAssembly memory.

8. **Errors.** A task that throws fails only its own promise, and the worker goes on. A worker that stops during a task fails that task. The next task starts a new worker. A worker that cannot start fails the pool, because the next worker would fail the same way.

9. **Share compiled code; share data only where the platform permits it.** The main thread compiles the engine one time and posts the compiled modules to each worker. In the browser, read-only data (the G2P data and the model weights) goes in one `SharedArrayBuffer` only when the page is cross-origin isolated. Else each worker gets a copy. The engine still copies the data into its own memory, so the shared buffer saves the copies of the messages, not the memory of each worker. The component model does not permit a shared memory, so each worker holds its own decoded data.

10. **Affinity for a task with long-lived state.** In the player, the build lives in its worker, and the render task holds the canvas. A canvas cannot move to another worker. So a task can name an affinity. The tasks of one affinity run in order on one worker of their own. That worker runs no other task, does not count in the size, and is not recycled. The build gets its cues from the page, and the page runs each cue as a task, so the build never waits for a task.

11. **The browser's size and start.** In the browser, the size (`browserSize` of `aula-project`) is the number of logical CPUs less one for the page, and not more workers than half the device memory holds, where the browser gives it. A browser does not say which CPUs are physical cores. The player does not warm a worker: the first cue comes just after the first load of the engine, and a warm worker would make that load slower.

## Rejected options

- **Child processes:** each process compiles and holds its own copy of the engine. A thread shares the compiled code, and `terminate()` frees its memory too.
- **A new worker only when more than 4 tasks wait for each ready worker, with a slow start (1, 2, 4, 8):** a one-chapter command then ran on one or two workers while all its cues were needed now. A worker for each waiting task costs memory (about 340 MB a narrator), and `poolSize` limits it by the free memory.
- **Long-lived workers outside the pool in the player:** each loads its own engine, and the cues run one after the other.

## Consequences

A new kind of slow work is a task module on this pool, not a new worker. The task function gets only the capabilities of a task, so it cannot wait for another task. A part of the work that keeps state in its worker uses an affinity.
