# aula-contract

<!-- cargo-rdme start -->

The contract between aula and a host of its videos ([the records](../../docs/contracts/build-play.md)):
what `aula build-cloud` writes, and what a player reads. It is the one source of both sides. A host in Rust
uses the types of this crate, and its program writes them as TypeScript for the CLI and the player.

`pnpm install` and `pnpm build:engine` run the program and write
`packages/aula-contract/src/generated/contract.ts`. The package `aula-contract`
gives it to the others, and also has the readers of the records.

| Record | Who writes it | Who reads it |
| --- | --- | --- |
| `BuildJson`, with a `SnapshotVideo` and a `PlayFile` for each video | `aula build-cloud` | The host. `player` of a `PlayFile` is for the player of the same release |
| `VideoTimes`, next to the scenes of a video | `aula build-cloud` or `aula build` | The player of the same release |
| `Start` | The host, in the page of the player | The player |
| `PlayerMessage` | The player in a frame | The page of the host |
| `PageMessage` | The page of the host | The player in a frame |
| `PlayerList` | `aula player` | The host |
| `SoundList` | `aula speak` and `aula music`, in the page of their sounds | That page, which a person opens from the disk |
| `aula_json::AulaJson` | The author of a project | The CLI and the host |

`link_id` has the form of a link id in an `aula.json`, and the fix of a wrong one: the CLI and the host both give this fix.

`asset_cache` has the name and the limit of each folder where aula keeps a result: `aula` and the build server of a host both
write and clean these folders.

`typescript::File` writes Rust types as a TypeScript file, here and in each other crate that shares types with TypeScript.

## Change a record

1. Change the type here.
2. Run `pnpm install`. `cargo check` and `pnpm check:static` then give an error for each place that does
   not agree with the change.
3. If what a host does with it changes, correct `docs/contracts/build-play.md`. It does not copy the types.

<!-- cargo-rdme end -->
