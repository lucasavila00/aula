# aula-typescript

<!-- cargo-rdme start -->

Writes the Rust types and constants that TypeScript also uses as one TypeScript file, with
[ts-rs](https://github.com/Aleph-Alpha/ts-rs). `pnpm install` and `pnpm build:engine` run a program of
each crate that has such types (`scripts/engine-build.ts` of `packages/aula-engine`, `scripts/build.ts` of `packages/aula-contract`), and Git
does not keep the files:

| Crate | File |
| --- | --- |
| `aula-contract` | `packages/aula-contract/src/generated/contract.ts` |
| `aula-project-rules` | `packages/aula-engine/src/generated/project.ts` |
| `aula-site` | `packages/aula-engine/src/generated/site.ts` |
| `aula-sounds-page` | `packages/aula-engine/src/generated/sounds-page.ts` |
| `aula-narration` | `packages/aula-engine/src/generated/narration.ts` |
| `aula-check` | `packages/aula-engine/src/generated/check.ts` |
| `aula-cloud-contract` | `packages/aula-cloud-client/src/generated/contract.ts` |

Beff makes the parsers from the types.

## The types

| Rust | TypeScript |
| --- | --- |
| A number, also `i64` and `usize` | `number` |
| `Vec<T>` | `ReadonlyArray<T>` |
| `Option<T>` | `T \| null \| undefined`: Rust writes `null` |
| `Option<T>` with `#[serde(default, skip_serializing_if = "Option::is_none")]`: Rust leaves `None` out | `field?: T \| null \| undefined` |
| `Option<T>` with `#[ts(optional = nullable)]`: TypeScript can leave the field out in its own data | `field?: T \| null \| undefined` |

<!-- cargo-rdme end -->
