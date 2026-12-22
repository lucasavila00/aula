# aula-project

The projects of aula: repositories, workspaces, series, the bundler (esbuild, on a tree of files), the load of a video, the worker pool, and the build loop with its schedule.

The `aula` command and the web app must agree on what a video is, so both load it from the same bundle with this package. `./program` has the parts that only the command uses: the files of the disk and the load of a video from them.

The types of a video's build, its theme and its player settings (`src/video-types.ts`) and the views of a site (`VIEWS` of `src/views.ts`) live here: the page (a shell) and the CLI tests read them from a core package.

## The worker pool

The player has one pool for each page ([ADR 02](../../docs/adr/02-worker-pool.md)). Its core is here; its transport is in `packages/aula-player/src/pool/`.

To add a task:

1. Write it in a `*-task.ts` module: `export function name(capabilities: Capabilities<…>, arg: A): Promise<R>`. It takes at most `TaskCapabilities` and a structured-clone argument. It never imports the pool.
2. Add the module to `TaskModules` (`packages/aula-player/src/pool/tasks.ts`) and to `pool-worker-main.ts`.
3. Run it: `capabilities.pool.run(task, arg)`.
