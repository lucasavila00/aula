# aula-contract

<!-- cargo-rdme start -->

The contract between aula and a host of its videos ([the records](../../docs/contracts/build-play.md)):
what `aula build` writes, and what a player reads. It is the one source of both sides. A host in Rust
uses the types of this crate, and its program writes them as TypeScript for the CLI and the player.

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-engine/src/generated/contract.ts`. The code of a package imports it from
`aula-engine/contract`, which also has the readers of the records.

| Record | Who writes it | Who reads it |
| --- | --- | --- |
| `BuildMetadata`, with its `Snapshot` | `aula build --json-metadata` | The host |
| `VideoScript`, in the bundle of a video | `aula build` | The player |
| `MissingSpeech` | The host | `aula narrate` |
| `SiteMix` | `aula mix` | The host. Its `player` is for the player of the same release |
| `VideoTimes`, next to the scenes and the final sounds of a video | `aula mix`, or `aula build --prebuilt` | The player of the same release |
| `HostData` | The host | The player |
| `FullStart` | The host | The full player |
| `LiteStart` | The host | The lite player |
| `PlayerMessage` | The player in a frame | The page of the host |
| `PageMessage` | The page of the host | The player in a frame |
| `AulaPlayer` | The npm package `@beff/aula-cli` | The host |
| `AulaProgram` | The npm package `@beff/aula-cli` | The `aula` command of the same package |

## Change a record

1. Change the type here.
2. Run `pnpm install`. `cargo check` and `pnpm check:static` then give an error for each place that does
   not agree with the change.
3. If the behaviour changes, correct `docs/contracts/build-play.md`. It does not copy the types.

<!-- cargo-rdme end -->
