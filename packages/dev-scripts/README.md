# dev-scripts

## What it is

The tools of this repository: the test runner, the static checks, the benchmarks, the lint rules, and the scripts that choose the jobs of CI and check a release.

It is an app that aula does not ship. It knows the words of a repository: crate, package, job, release. It can import each package, and no package imports it.

## What it refuses

- **The build of one package.** `pnpm install` runs that build before this package is ready. So the build is in the `scripts/` folder of its own package.
- **A test of one package.** It is in the `test/` folder of that package. A test here is about the whole repository, or needs packages that must not import each other.
- **Code that a package imports.** A helper that a package needs looks right here, but a package would then depend on all the others.

## What it exports

It has no `exports`. `package.json` of the root has the commands, and the workflows of `.github/` call the other scripts.

The commands of a person or an agent:

| Command | What it does | CI runs it too |
| --- | --- | --- |
| `pnpm check:static [rust\|js]` | The format, the lint, the types, the dead code and the boundary test | The jobs `rust-lint` and `lint`. The pre-push hook runs all of it |
| `pnpm test [<suite>]` | The Rust tests, then Vitest. A suite is `rust`, `rust-cloud` or `vitest` | Each suite is a job |
| `pnpm check:bundles` | No file of the player is too new for the oldest browsers | The job `lint` |
| `pnpm build:cloud-images` | The two Docker images of aula-cloud | The jobs `cloud` and `one-vm`, and a release |
| `pnpm bench`, `pnpm bench:fps`, `pnpm bench:stress` | [The benchmarks](#benchmarks) and [the stress bench](#the-stress-bench) | `bench` and `bench:stress`, only by hand |
| `pnpm api-surface <crate>` | All that a crate exports, in one Markdown file ([ADR 21](../../docs/adr/21-every-boundary-is-chosen.md)) | No |
| `pnpm repolice <command>` | It keeps the state of [repolice](../../repolice-crates/repolice-cli/README.md): the check of each rule of `repolice/rules/` against each package, by agents. Each AI that starts the agents follows the `prompts/run.md` of repolice; the Workflow tool of Claude Code has `repolice-workflow.js` | No |
| `node packages/dev-scripts/cloud-sample.ts` | Two sample videos in the aula-cloud of `compose.yaml` ([the guide](../../docs/cloud/compose.md)) | No |

The scripts that only CI and a release call:

| Script | What it does | Who calls it |
| --- | --- | --- |
| `ci-changes.ts` | It gives the jobs that a pull request needs, from the files that it changes | The job `changes` |
| `components-cache.ts` | It gives the folders and the key of the cache of `pnpm build:engine` | The jobs `changes` and `engine`, and the setup of the other jobs |
| `together.sh` | It runs commands at the same time | The job `lint` |
| `pack-program.sh` | It builds, packs and starts the `aula` program of a system. On Linux, it only checks the file of the program for macOS | `program.yml` and `program-macos.yml` |
| `program-install-check.sh` | It installs the packed program and starts it | `pack-program.sh`, and `macos-test.yml` on a Mac |
| `pack-check.sh` | It packs the npm packages and checks them as a user gets them | The job `lint`, and `publish.yml` |
| `release-check.sh`, `release-versions-check.ts` | They check the version of a release in npm, GitHub and ghcr.io | `publish.yml`, before and after the release |
| `compose-version.ts` | It writes the new version into the Compose files | `pnpm version-packages` |

Two other parts have no command:

- `lint-plugin.ts` has the lint rules `aula/…`. `oxlint.config.ts` loads it.
- `imports.ts` and `separate.ts` have the imports, the kind and the reason of each crate and package. The boundary test reads them.

## What it does not do

| Work | Who does it |
| --- | --- |
| Build the engine, the player and the `aula` program | The scripts of `aula-engine`, `aula-player` and `aula-cli` |
| Test in a real browser, and choose the groups of these tests | [`web-tests`](../web-tests/README.md) |
| Measure the Rust engine | [`aula-bench`](../../crates/aula-bench/README.md) |
| Measure the memory of the program | `aula-runtime` |
| The rules for the text of a video | [`@beff/aula-method`](../aula-method) |

## Benchmarks

| Command | Measures |
| --- | --- |
| `pnpm bench [<folder>]` | `aula check` and `aula preview` of one video |
| `pnpm bench:fps [<folder>...]` | The load of the page of a video, and the paint times on a screen of 60 Hz |
| `cargo run --release -p aula-bench` | The native Rust engine on a fixed workload: time and allocations |

Run `pnpm build:aula` before the first two. In CI, `gh workflow run bench.yml [-f video=<folder>]` runs the first and the last one.

None of them keeps a history: compare the artifacts of two runs.

## The stress bench

`pnpm bench:stress [<case>...]` (`stress.ts`) runs `aula preview` on chapters at growing sizes to find panics, stack overflows, and memory or time that grows too fast. The cases are in `stress-cases.ts`. It runs only on Linux, after `pnpm build:aula`. CI runs it only by hand: `gh workflow run stress.yml [-f cases="<names>"]`.

- Each case says how fast its memory can grow (`order`).
- A case with a `limit` also goes above a limit of the engine. There, the engine must give a clear error.
- The budgets of each point are 1.5 GiB of memory and 60 s.
- When a case fails, keep the case and its budget, and open an issue. Do not raise a budget.

## The allocation checks

An allocation check counts the memory that a hot path takes ([ADR 01](../../docs/adr/01-allocation-policy.md)). Each one is a Cargo test target of its own with `harness = false`, in the crate that it checks, because the counter is global. Add a new one as a `[[test]]` target, never in the parallel unit tests.

## Manim parity

`test/manim-parity.test.ts` compares `m` with Manim CE. It runs only with `AULA_MANIM_PARITY=1` and `AULA_MANIM_PYTHON` set to the Python of `packages/dev-scripts/manim/` (`uv sync --frozen`). CI runs it only by hand: `gh workflow run manim.yml`. These variables are for development only: do not name them in other docs.

## The pre-push hook

`pnpm install` sets `core.hooksPath` to `.githooks`. The hook runs `pnpm check:static` (`check-static.ts`). When the engine components are missing, it skips the checks that read them, for example the types, the lint, the boundary test and knip.
