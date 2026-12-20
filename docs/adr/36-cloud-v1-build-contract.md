# ADR 36: From aula v1, aula-cloud talks to a video's aula through one versioned contract for building and for playing

## Decision

From aula v1, aula-cloud keeps every video working that a v1.x aula made. Before v1, it keeps nothing ([ADR 27](27-cloud-reset-before-v1.md)).

- **A finished build never changes.** Its site, its cues and the player of its aula version stay in R2 ([ADR 33](33-cloud-r2-is-immutable.md)). aula-cloud never builds an old commit again and never changes an old player. So each built video plays forever with the player that it was built with.
- **One command, one file.** A build runs the video's own aula (the version of its lock file), which can be older than the install. The build runs one command of it: `aula site <out> --narration --narrator-url <url> --json-metadata <file>`. It checks, narrates and makes the site, and writes one metadata file. The cloud also gives `--thumbnails <folder>`: the command draws a PNG of each video, and the metadata file names each path. The cloud reads only this file: each fact (the result, the videos and their pages, the series, the player, the CDN files, the narration, the thumbnails) is a named field, never inferred from the files of the site. The folder names `aula-npm/` (the player) and `aula-cdn/` (the CDN files) of a site are in the contract: `NPM_FOLDER` and `CDN_FOLDER` of `aula-cloud-core`. The command is cheap: the site renders no video and no audio of the chapters; only the narration makes audio. The command, the narration service and the metadata file are the build API of the contract.
- **The host gives a player two small records.** A built player reads what the host serves it: the host data `aula-host.json` at the site root (the base URL of the CDN files, and the voice, the build and the folder of the cues of the site) and, in the card of the chat, the `aula-lite` element (the site, the video and its page). The player reads `contract` first. This is the player API of the contract: a newer install gives an older player what that player reads.
- **One number.** Both parts follow one number, `CONTRACT` of `aula-cloud-core`. A reader accepts only its own number: there is no range. A change that an older aula cannot follow, on either side, makes a new contract. From aula v1, the install keeps each contract; the old one stays.
- **A video with an aula that is too old is refused.** The build fails with one line that names the version and the fix ("aula 0.43.1 does not write contract 1: use @beff/aula-cli 0.44.0 or later"), before `aula site` runs. Another contract is refused with one line too ("aula X writes contract N: this install reads contract 1: update aula-cloud"), and a player of another contract says "aula-cloud follows contract N: the player of this video follows contract 1: build the video again".
- **CI builds with the first and the last aula of each contract.** aula is released often, so the test does not build with each release. For each contract, it builds one fixture with the first release that writes it (the oldest aula that the contract keeps working) and the last one, against the current Worker, and plays each with the player of its version through the current host: that is the check of the player API with an older player. `CONTRACT_AULA` of `aula-cloud-core` gives the first and the last release of each contract; `pnpm version-packages` updates it. A change that breaks a contract fails CI.
- **Public API.** The contract, the git layout ([ADR 31](31-cloud-git-is-the-only-ledger.md)), the R2 keys ([ADR 33](33-cloud-r2-is-immutable.md)) and the MCP tools are the public API of aula-cloud. They change only in a major version of aula.

## Why

The install updates on its own schedule; each video keeps the aula it was made with. Today the build calls four commands of aula (`check`, `narrate`, `site`, `diff`), with their flags and files. Each one is a place where a new install and an old aula can disagree. One command and one file with a numbered contract make that one place, and a test can check it at both ends of each contract.

## Consequences

- Before v1, a video with an aula older than the first of contract 1 fails with one line.
- A new feature of the build (for example the MP4 of a video) that an older aula cannot make is only for the contracts that have it. An older video builds without it.
- The players of each released aula stay in R2 for as long as the install keeps that contract.

The reference of contract 1 is [docs/contracts/build-play.md](../contracts/build-play.md).
