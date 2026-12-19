# ADR 34: From aula v1, aula-cloud talks to a video's aula through one versioned contract

## Decision

From aula v1, aula-cloud keeps every video working that a v1.x aula made. Before v1, it keeps nothing ([ADR 27](27-cloud-reset-before-v1.md)).

- **A finished build never changes.** Its site, its cues and its player stay in R2 ([ADR 33](33-cloud-r2-is-immutable.md)). aula-cloud never builds an old commit again and never changes an old player. So each built video plays forever with the player that it was built with.
- **The site holds its player.** The site of the contract holds every player file that its pages load, by relative path. aula-cloud keeps no list of players by aula version: it stores the player files of each site one time each.
- **One command, one contract.** A build runs the video's own aula (the version of its lock file), which can be older than the install. That aula and the install meet at one place: the command `aula cloud-build --contract <n> <in> <out>`. It reads one manifest and writes one manifest and the site. The narration requests, `aula-cloud-voice.json`, `aula-cue/<hash>` and the player files of the site are part of the contract. The build runs no other command of aula and reads no other file of it.
- **The install keeps every contract.** The contract has a number. A release of aula-cloud answers every contract from 1 up. A change that an older aula cannot follow makes a new contract; the old one stays.
- **A video with an aula that is too old is refused.** The build fails with one line that names the version and the fix ("aula 0.41.0 has no cloud build: use aula 1.0 or later"), before it runs anything.
- **CI builds with each released aula.** A test builds one fixture with each released aula v1.x, against the current Worker, and plays it with the player that its site holds. A change that breaks an older aula fails CI.
- **Public API.** The contract, the git layout ([ADR 31](31-cloud-git-is-the-only-ledger.md)), the R2 keys ([ADR 33](33-cloud-r2-is-immutable.md)) and the MCP tools are the public API of aula-cloud. They change only in a major version of aula.

## Why

The install updates on its own schedule; each video keeps the aula it was made with. Today the build calls four commands of aula (`check`, `narrate`, `site`, `diff`), with their flags and files. Each one is a place where a new install and an old aula can disagree. One command with a numbered contract makes that one place, and a test can check it for each released aula.

## Consequences

- Before v1, the build keeps calling the commands of today, and a video with an older aula fails.
- A new feature of the build (for example the MP4 of a video) that an older aula cannot make is only for the contracts that have it. An older video builds without it.
- The player files of each site stay in R2 with the site.
