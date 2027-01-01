# aula-contract

<!-- cargo-rdme start -->

## What it is

The contract between aula and what it does not call: a host of its videos, a player, a page, a speech server and the author of
a project ([the records](../../docs/contracts/build-play.md)). It has the types of what they exchange, and each side in Rust
uses these types. Its program writes the types of the pages as TypeScript, for the CLI, the player and the web app of
aula-cloud.

## What it refuses

**A type is here only when two programs, or a program and a page, exchange it.** Two crates of one program that share a type
are not a reason. These look right here, and are not:

- **The text and the stored speech of a sentence.** Two programs use the same files, but the two get their bytes and their
  names from `aula-narration`.
- **What a commit changes in a video.** It comes from two `SnapshotVideo`, but only the server of aula-cloud and its web app
  exchange it: `aula-cloud-contract` has it.

It opens no file, asks no server and makes no record.

## What it exports

| Concept | Who writes it | Who reads it |
| --- | --- | --- |
| `BuildJson`, with a `SnapshotVideo` and a `PlayFile` for each video | `aula build-cloud` | The host. `player` of a `PlayFile` is for the player of the same release |
| `VideoTimes`, next to the scenes of a video | `aula build-cloud` or `aula build` | The player of the same release |
| `Start` | The host, in the page of the player | The player |
| `PlayerMessage` | The player in a frame | The page of the host |
| `PageMessage` | The page of the host | The player in a frame |
| `PlayerList` | `aula player` | The host |
| `DrawnFrames`, a line of the progress | `aula export-cloud` | The host |
| `SoundList` | `aula speak` and `aula music`, in the page of their sounds | That page, which a person opens from the disk |
| `aula_json::AulaJson` | The author of a project | The CLI and the host |
| `link_id`: the form of a link id in an `aula.json`, and the fix of a wrong one | The author of a project | The CLI and the host: the two give the same fix |
| `ServerVoices`, and the header `SPEECH_COST` with its `Dollars` | [A speech server](../../docs/contracts/speech-server.md) | `aula` |
| `SpeechRequest`, with the `WordSounds` of its text | `aula` | A speech server |
| `settings_file`, and the setting `MaxMemoryGigabytes`, which a computer and aula-cloud have | A person | `aula` and the two servers of aula-cloud |
| `asset_cache`: the name and the limits of each folder where aula keeps a result | `aula` and the build server of a host | The same two: each one also cleans the folders |

`typescript` is not a part of the contract. It starts the TypeScript file of each crate of aula that shares types with
TypeScript: a file that uses the types of the contract imports them, and does not declare them again.

## What it does not do

| Work | Who does it |
| --- | --- |
| Make the records of a build | `aula-runtime` |
| The bytes and the name of a stored speech, and the text that a voice gets | `aula-narration` |
| The pages and the actions of aula-cloud, and what a commit changes | `aula-cloud-contract` |
| The calls between the two servers of aula-cloud | `aula-cloud-rules`, in `s2s` |
| Write a Rust type as TypeScript | `aula-typescript` |
| Read a record in TypeScript, and refuse a wrong one | The package `aula-contract` |
| Clean the folders of the asset cache | `cached-dag` |

## Change a record

1. Change the type here.
2. Run `pnpm install`. It writes `packages/aula-contract/src/generated/contract.ts` again. `cargo check` and
   `pnpm check:static` then give an error for each place that does not agree with the change.
3. If what a host does with it changes, correct `docs/contracts/build-play.md`. It does not copy the types.

<!-- cargo-rdme end -->
