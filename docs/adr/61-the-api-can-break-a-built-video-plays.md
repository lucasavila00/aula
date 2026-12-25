# ADR 61: The API can break after v1, but a built video always plays

## Decision

After aula v1, a release can still break the source of a video. It can never break a video that is already built.

| What | After v1 |
| --- | --- |
| The API that a video is written with: the Manim API, `m`, the kits, `aula.json` | A release can change or remove any part of it |
| The formats that one release writes and reads itself: the video bundle, the scene, the times of a video | A release can change them |
| A built video | It plays as it is, with no new build and no work of an agent |

## Why

**The API must be able to change.** We will find bugs in it, and we correct them, also when a video needs the wrong behaviour. An agent writes the videos. When an agent upgrades a project to a new aula, it reads the errors of `aula check`, looks at the pictures and repairs the source in the same work. So a break costs little, and an API that keeps its old mistakes costs more.

**A built video must not change.** Nobody works on it: a person only opens its link. An agent repairs source, but it cannot repair a compiled `.wasm`.

## How a built video keeps playing

- A built video plays with the player and the engine of the release that built it. An upgrade of aula in the project, or of the host, does not replace them.
- The files that it loads never change and are never deleted: [the CDN files](38-asset-host.md) and [the files of a site](44-each-name-has-a-hash.md). The one limit is an install that loses its volume `builds`: a person then [builds the site again](46-cloud-server.md#the-built-videos-have-no-backup).
- So after v1, what an old player exchanges with a newer host must continue to work: [the host data, the start and the messages](../contracts/build-play.md), and the [stored speech](59-speech-is-one-sentence.md).

## A host reads only what is made for a host

One host serves the videos of all releases. So it reads only the records that the CLI writes for a host: the metadata of a build and `mix.json`. It never opens a file that a release writes for its own player. It keeps the bytes and serves them.

When a host needs a fact of such a file, the CLI writes the fact in a record for the host. For example, `mix.json` has the names of the files of a video and the start of each sentence.

[What can change](../contracts/build-play.md#what-can-change) lists each part and its rule.

## Consequences

- A project gets a new API only when someone upgrades its aula. Its new builds then use it, and its older builds stay as they are.
- The changelog of a release says what breaks in the source, so that an agent can repair it.
- Before v1, [ADR 27](27-cloud-reset-before-v1.md) applies: a reset of an install deletes its built videos too.
