# Contracts

A contract says what two programs exchange, or what a program stores.

| Contract | What it covers |
| --- | --- |
| [Build and play](build-play.md) | What a host exchanges with the CLI and with the player |
| [Stored data](stored-data.md) | The database and the files of an aula-cloud install |
| [Git](git.md) | The repositories of aula-cloud: the refs, a push and a publish |
| [Public URLs](public-urls.md) | The URLs of aula-cloud, and which ones keep working after v1 |
| [CDN](cdn.md) | The large files that a player loads |
| [Voices](voices.md) | The ids of the voices, and who speaks each one |
| [Speech server](speech-server.md) | The two requests of a server that speaks the voices that are not of aula |

## The rules

1. **A record is a Rust type in serde JSON.** The format is the JSON, in UTF-8, that `serde_json` writes for the Rust type, with the serde attributes of the type. The Rust type is the whole definition, with its comments. A contract names the type, and says who writes the record, who reads it, when, and what a reader refuses.
2. **No value has one meaning.** `null`, `undefined` and a missing field are the same: `Option<T>` in Rust, and `T | null | undefined` in TypeScript. A reader takes all of them, and no format gives them different meanings. A reader ignores a field that it does not know. In a settings file, such a field is an error.
3. **A date** is ISO 8601 text in UTC, with milliseconds. **A length of time** is in seconds. A field with another unit says it in its name or in its comment.
4. **The contract number** (`CONTRACT` in [`crates/aula-contract`](../../crates/aula-contract/src/lib.rs)) is only in the metadata of a build. It is 1 until aula v1: before it, a format changes in place ([ADR 27](../adr/27-cloud-reset-before-v1.md)). From aula v1, [What can change](build-play.md#what-can-change) says what a release can change with no new number. What a player and its host exchange has no number.

## The formats that are not serde JSON

| Format | Why |
| --- | --- |
| [The stored speech](build-play.md#the-narration-step) | One request gives the word times and the samples. The word times are serde JSON, and the samples are sound. |
| [The message of a version](git.md#the-message) | People read it in `git log`, and lines of the form `Name: value` are usual in git. |
| `?at=` of [a video link](public-urls.md#video-links), and [the start of a player](build-play.md#what-the-host-serves) | They are URLs. |
| [`hosted.tsv`](cdn.md#the-manifest) | One file is one line in a diff. |
