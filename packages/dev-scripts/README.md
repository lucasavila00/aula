# dev-scripts

The scripts and the repository-wide tests of aula, such as the test runner, the lint plugin and the test of the package boundaries.

It is a separate package because it is tooling. It can import every package, and no package imports it. Keeping it apart keeps that rule simple, and keeps it out of what aula ships.

## Benchmarks

| Command                             | Measures                                                                                                                                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm bench [<folder>]`             | `aula check` and `aula preview` of one video. CI: `gh workflow run bench.yml [-f video=<folder>]`.                                                                                                              |
| `pnpm bench:fps [<folder>...]`      | The build of the page and the paint times at the built frame rate (`FPS`). To try another rate, change `FPS` in `crates/aula-stage/src/chapter.rs` and `packages/aula-engine/src/run.ts`, and do not commit it. |
| `cargo run --release -p aula-bench` | The native Rust engine on a fixed workload: time and allocations.                                                                                                                                               |

None of them keeps a history: compare the artifacts of two runs.

## The stress bench

`pnpm bench:stress [<case>...]` (`stress.ts`) runs `aula preview` on chapters at growing sizes to find panics, stack overflows, and memory or time that grows too fast. The cases are in `stress-cases.ts`. CI runs it only by hand: `gh workflow run stress.yml [-f cases="<names>"]`.

- A case of kind (a) must grow linearly. A case of kind (b) has a limit, and above it the engine must give a clear error.
- The budgets at each point, above `baseline`: memory 1.5 GiB of the process, 60 s.
- When a case fails, keep the case and its budget, and open an issue. Do not raise a budget.

## The allocation checks

Each allocation check is its own Cargo test target with `harness = false`, in the crate that it checks, because the counter is global. Add a new one as a `[[test]]` target, never in the parallel unit tests. ADR 01 has the rules.

## Manim parity

`packages/dev-scripts/test/manim-parity.test.ts` compares `m` with Manim CE. It runs only with `AULA_MANIM_PARITY=1` and `AULA_MANIM_PYTHON` set to the Python of `packages/dev-scripts/manim/` (`uv sync --frozen`). CI runs it only by hand: `gh workflow run manim.yml`. These variables are for development only: do not name them in other docs.

## The fixtures of the cloud pages

`node packages/dev-scripts/cloud-fixtures.ts <name>=<path>...` (`cloud-fixtures.ts`) saves the props of pages of a live aula-cloud install as the Storybook fixtures of the draft and version pages. It reads the origin and the cookie of a signed-in tab from `AULA_CLOUD_URL` and `AULA_CLOUD_COOKIE`, and writes no cookie or token. Only a person runs it: an agent gets no cookie.

## The pre-push hook

`pnpm install` sets `core.hooksPath` to `.githooks`. The hook runs `pnpm check:static` (`check-static.ts`). It skips the types, the lint and knip when the engine components are missing.
