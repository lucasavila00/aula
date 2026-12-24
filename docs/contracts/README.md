# Contracts

A contract says what two programs exchange, or what a program stores for a later release.

| Contract | What it covers |
| --- | --- |
| [Build and play](build-play.md) | What a host exchanges with the CLI and with the player |
| [Stored data](stored-data.md) | The database and the files of an aula-cloud install |
| [Git](git.md) | The repositories of aula-cloud: the refs, a push and a publish |
| [Public URLs](public-urls.md) | The URLs of aula-cloud |
| [CDN](cdn.md) | The large files that a player loads |
| [Voices](voices.md) | The ids of the voices, and who speaks each one |

## The rules

1. **The format is JSON, in UTF-8.** The table below has the other formats.
2. **The Rust type is the definition.** Its comments give the meaning, the unit and the range of each field. A contract links to the type and gives one example. It does not copy the type.
3. **Names** are in camelCase. If the unit of a field is not clear, its name has the unit.
4. **No value has one meaning.** `null`, `undefined` and a missing field are the same: `Option<T>` in Rust, and `T | null | undefined` in TypeScript. A reader takes all of them, and no format gives them different meanings. A reader ignores a field that it does not know. In a settings file, such a field is an error.
5. **A union** has one field that says which case it is. A new union uses `kind`.
6. **A date** is ISO 8601 text in UTC, with milliseconds. **A length of time** is in seconds. A field with another unit has the unit in its name or in the comment of its type.
7. **The contract number** (`CONTRACT` in [`crates/aula-contract`](../../crates/aula-contract/src/lib.rs)) goes up by 1 in the release whose formats changed.

Before aula v1, a change can break each format. The new release has no code for the old format.

## The formats that are not JSON

| Format | Why |
| --- | --- |
| [The stored speech](build-play.md#the-narration-step) | One request gives the word times and the samples. The word times are JSON, and the samples are sound. |
| [The message of a version](git.md#the-message) | People read it in `git log`, and lines of the form `Name: value` are usual in git. |
| `?at=` of [a video link](public-urls.md#video-links), and [the start of a player](build-play.md#what-the-host-serves) | They are URLs. |
| [`hosted.tsv`](cdn.md#the-manifest) | One file is one line in a diff. |
