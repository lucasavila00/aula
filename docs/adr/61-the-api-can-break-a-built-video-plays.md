# ADR 61: The API can break after v1, but a built video always plays

| What | After aula v1 |
| --- | --- |
| The API that a video is written with, and `aula.json` | A release can change or remove any part |
| A format that one release writes and reads itself, such as a scene | A release can change it |
| A built video | It plays as it is, with no new build |

**The API must be able to change.** An agent that updates a project reads the errors and repairs the source, so a break costs little. The changelog says what breaks.

**A built video must not change.**

- It plays with the player of the release that built it. An update of the project or of the host does not replace this player.
- The files that it loads never change and are never deleted: [the CDN files](38-asset-host.md) and [the files of an install](46-cloud-server.md#a-file-never-changes).

## The contract with a host

One host serves the videos of all releases, and follows [the build and play contract](../contracts/build-play.md).

- **A host reads only what the CLI writes for a host.** It never opens a file that a release writes for its own player: it keeps the bytes and serves them. When a host needs a fact of such a file, the CLI writes the fact for the host.
- What the CLI and the host exchange has a contract number. A host refuses another number.
- What a player and its host exchange has no number, because nobody can correct a built player. It only grows ([what can change](../contracts/build-play.md#what-can-change)).

Before v1, [a reset](27-cloud-reset-before-v1.md) deletes the built videos too.
