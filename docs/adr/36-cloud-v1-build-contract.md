# ADR 36: From aula v1, aula-cloud talks to a video's aula through one versioned contract

## Decision

From aula v1, aula-cloud keeps every video working that a v1.x aula made. Before v1, it keeps nothing ([ADR 27](27-cloud-reset-before-v1.md)).

- **A finished build never changes.** Its site, its cues and the player of its aula version stay in R2 ([ADR 33](33-cloud-r2-is-immutable.md)). aula-cloud never builds an old commit again and never changes an old player. So each built video plays forever with the player that it was built with.
- **One command, one file.** A build runs the video's own aula (the version of its lock file), which can be older than the install. The build runs one command of it: `aula build --json-metadata <file> --narration <url>`. It checks, narrates and makes the site, and writes one metadata file: the errors, the videos, the snapshot of each video and the times. The cloud reads only this file. The command is cheap: the site renders no video and no audio of the chapters; only the narration makes audio. The narration requests, `aula-cloud-voice.json`, `aula-cue/<hash>` and the files of the site are part of the contract.
- **The install keeps every contract.** The metadata file says its contract number. A release of aula-cloud reads every contract from 1 up. A change that an older aula cannot follow makes a new contract; the old one stays.
- **A video with an aula that is too old is refused.** The build fails with one line that names the version and the fix ("aula 0.41.0 has no aula build: use aula 0.43.0 or later", where 0.43.0 is the first release that writes contract 1), before `aula build` runs. A metadata file with a contract number the install does not know is refused with one line too ("aula X writes contract N: this install reads up to M: update aula-cloud").
- **CI builds with the first and the last aula of each contract.** aula is released often, so the test does not build with each release. For each contract, it builds one fixture with the first release that writes it (the oldest aula that the contract keeps working) and the last one, against the current Worker, and plays each with the player of its version. `CONTRACT_AULA` of `aula-cloud-core` gives the first and the last release of each contract; `pnpm version-packages` updates it. A change that breaks a contract fails CI.
- **Public API.** The contract, the git layout ([ADR 31](31-cloud-git-is-the-only-ledger.md)), the R2 keys ([ADR 33](33-cloud-r2-is-immutable.md)) and the MCP tools are the public API of aula-cloud. They change only in a major version of aula.

## Why

The install updates on its own schedule; each video keeps the aula it was made with. Today the build calls four commands of aula (`check`, `narrate`, `site`, `diff`), with their flags and files. Each one is a place where a new install and an old aula can disagree. One command and one file with a numbered contract make that one place, and a test can check it at both ends of each contract.

## Consequences

- Before v1, a video with an aula older than the first of contract 1 fails with one line.
- A new feature of the build (for example the MP4 of a video) that an older aula cannot make is only for the contracts that have it. An older video builds without it.
- The players of each released aula stay in R2 for as long as the install keeps that contract.
