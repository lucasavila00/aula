# aula-project

The projects of aula: repositories, workspaces, series, the bundler (esbuild, as WebAssembly, on a tree of files), the load of a video, the worker pool, and the build loop with its schedule.

The `aula` command and the web app must agree on what a video is, so both load it from the same bundle with this package. Node is the compiler frontend: `./node` has the parts that need Node to write and import the bundle of a repository and the host.

The types of a video's build, its theme and its player settings (`src/video-types.ts`) and the views of a site (`VIEWS` of `src/views.ts`) live here: the page (a shell) and the CLI tests read them from a core package.

## The worker pool

The CLI and the player each have one pool per process (ADR 02). The core is here; the transports are `src/pool-node.ts` (the CLI) and `packages/aula-player/src/pool/` (the browser).

To add a task:

1. Write it in a `*-task.ts` module: `export function name(capabilities: Capabilities<…>, arg: A): Promise<R>`. It takes at most `TaskCapabilities` and a structured-clone argument. It never imports the pool or `node:child_process`.
2. Name it in the main process: `const TASK = nodeTask<typeof module.name>(url, "name")`. Add the module to the entries of `packages/aula-cli/scripts/bundle.ts` and `knip.jsonc`.
3. Run it: `capabilities.pool.run(TASK, arg)`.
