# ADR 02: Worker pool

## Context

The CLI does three kinds of slow work: it narrates the cues of a video, it renders the chapters, and it checks the projects of a playlist. Before [#937](https://github.com/lucasavila00/aula/pull/937), each kind had its own way to run in parallel (one process per chapter, a check pool), and the cues ran one after the other. A worker that runs the narrator holds the engine, the G2P data and the model. WebAssembly memory does not get smaller while its owner lives.

## Decision

1. One pool for any task ([#938](https://github.com/lucasavila00/aula/issues/938)). A task names a module and an exported function, and gives one argument. All tasks share one FIFO queue. Cues, chapter renders and playlist checks are tasks.

2. A core with no platform in it (`@beff/aula-project/pool`): the queue, the worker states, the growth rule, the protocol, `PoolCapability` and the rules on errors. A transport gives it workers: worker threads in Node (`pool-node.ts`), Web Workers in the browser ([#939](https://github.com/lucasavila00/aula/issues/939)).

3. Worker threads in Node, not child processes ([#943](https://github.com/lucasavila00/aula/pull/943)). The threads of one process share the compiled code of WebAssembly, so a second worker costs about 80 MB, not 320 MB. The main thread posts the compiled core modules of the engine to each thread (`engineModules`). `terminate()` ends a thread and frees its WebAssembly memory, so a worker whose memory is 1 GiB or more after a task is still stopped and replaced. The memory of a thread is its V8 heap plus its external memory (which holds its WebAssembly memory): RSS is for the whole process, and a heap limit (`resourceLimits`) does not count WebAssembly memory.

4. A task never waits for a task. A waiting worker holds its CPU, and with all workers waiting the pool stops. This is in the types (only the main process has a `Pool`; `nodeTask` takes only a function that needs at most `TaskCapabilities`: no pool, no spawn), at run time (`run` in a worker throws `task-in-task`) and in the lint (a `*-task.ts` file cannot import the pool or `node:child_process`).

5. Growth on counts only (`workersToStart`). The first task starts one worker. A new worker starts when more than 4 tasks wait for each ready worker. No more workers load at the same time than are ready (at least 1), so a long queue grows the pool 1, 2, 4, 8. The pool never shrinks. A command that narrates starts one worker at once and loads its narrator (`warm`), so its load overlaps the start of the command.

6. Size by physical cores and free memory (`poolSize`): one worker for each physical core (`/proc/cpuinfo`, else the logical CPUs, and never more than `os.availableParallelism()`), and not more workers than `os.freemem()` holds at 384 MiB a worker (8 workers added about 3.0 GB in the export above). At least 1.

7. Lazy loading by kind. A worker loads the parts of a kind of task (the engine, G2P and the model; or the renderer) on its first task of that kind. A task goes to an idle worker that already ran a task of its module.

8. The engine loads in 0.03 s, not 5 s, where there is no JSPI (Node 24, Firefox, Safari). jco's glue tests each of 185 exports with `WebAssembly.promising` and drops the result. Each test threw, and each throw in the long init function of the glue cost about 25 ms. While the glue runs, a missing `promising` is a function that gives its argument back.

## Decision rule

A pool change must keep the bytes: the same task gives the same result on any worker and with any pool size. A change to growth or size must show the time and the memory of `aula timeline examples/first-video` (a small project) and of `aula export examples/bank-funding-and-solvency` (a large one) on the same machine, before and after.

## Evidence

AMD Ryzen 7 5700 (8 cores, 16 CPUs), 31 GB, Node 24.

| Work | Result | Keep? |
| --- | --- | --- |
| Cues one after the other (before #937) | `timeline first-video` 6.2–6.8 s | No |
| Process pool, one worker per CPU, one per waiting task (#937) | `timeline first-video` 11.5–11.7 s; export 2:02, 16 workers, 6.9 GB of workers | No |
| Engine load without the `promising` throws | 5.0 s to 0.03 s for each process and each worker | Yes |
| Growth on counts, size by cores, one warm worker (processes) | `timeline first-video` 1.2–1.3 s; export 1:29, 4.5 GB in all | Yes |
| Worker threads | 1, 2, 4, 8 threads with a loaded narrator: +339, +366, +567, +880 MB to the process; one process with a loaded narrator: 320 MB more than bare Node | Yes |
| Worker threads, growth, size, warm worker | `timeline first-video` 1.1–1.2 s; export 1:33 (8 workers, 3.8 GB in all, 883% CPU); export on 1 CPU 5:13 (1.1 GB); the same audio bytes in all runs | Yes |
| Compile of the engine's core modules | 25 ms (so posting the compiled modules saves little time; it saves reading and compiling them again) | Yes, cheap |

One worker by part, before the engine fix:

| Part | Time | Memory |
| --- | --- | --- |
| Bare Node | – | 64 MB |
| The imports of the worker | 0.12 s | 38 MB |
| The engine (WebAssembly) | 5.0 s (0.03 s after the fix) | 24 MB |
| G2P data (dictionaries, tagger, eSpeak NG) | 0.06 s | 52 MB |
| The aula-voice model, first `time` | 0.28 s | 202 MB |
| The renderer (render task) | 0.02 s | 10 MB |

## Rejected options

- **Child processes** (the first version, #937): each worker compiled and held its own copy of the engine's code: about 320 MB for each worker, against about 80 MB for each extra thread. The reason to pick them (only the end of a process frees WebAssembly memory) does not hold: `terminate()` frees a thread's memory.
- **Shared read-only data in a `SharedArrayBuffer`** (G2P data, model weights): the engine copies them into its own WebAssembly memory and builds its tables there. To read them in place, the engine needs a shared WebAssembly memory: a change to the engine build, not to the pool. Each worker keeps its own copy (about 52 MB of G2P data and 33 MB of weights).
- **Time-based growth** (the mean time of a task, a wait threshold, the load time): the estimates are not reliable across machines and loads. Counts are.
- **Work stealing**: one shared queue already balances the load; the tasks take seconds; no task waits for a task.
- **tinypool**: a second pool with its own rules on errors and memory, for little gain over the core.
- **One worker for each logical CPU**: 16 workers held 6.9 GB in the export of #937, and the second thread of a core gives little to this work.
- **A worker for each waiting task** (#937): a burst of 3 cues started 3 workers and paid 3 loads for under 1 s of work.

## Consequences

New kinds of tasks go on this pool, with a task module, a `nodeTask`, and the entries of the bundle and of knip ([development.md](../agents/development.md#the-worker-pool)). The browser transport (#939) adds its part to this file.
