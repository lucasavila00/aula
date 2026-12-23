# ADR 32. The narration makes each cue once

## Decision

`aula build` records the words and timing inputs of each cue. The narration combines them with each pre-narrator of its video. See [Build and play](../contracts/build-play.md) for the hash, the command, the host data and the player rules.

aula-cloud looks in its stored files first. For the missing cues only, it runs `aula narrate`, with the aula that the repository installed. With no missing cue, it does not run.

`aula narrate` speaks a voice of aula itself. For another voice, it asks the host for the speech of one sentence at a time, and the host chooses the model and speaker by the voice id. A failure of the speech fails the build.

The install keeps each finished cue at `aula-cue/<hash>` forever. The first write wins. The narrators of a video are in its source (`theme.narration`): a change of them is a new commit.

## The speech service

`aula narrate` runs no code of the repository. It gets the speech from a port of the server's container that is open only while it runs. The code of a repository runs in `aula build`, which can send a request only to the app ([ADR 45](45-files-of-the-cli-and-the-cloud.md)). Thus it cannot make free speech, and it cannot store audio.

## Why

A speech server can give different samples on two calls. Keeping the samples and their word times together gives each viewer the same result and lets commits share unchanged cues. Playback asks for no speech.

Each site has its own version of the cue code. The program of the version that the site pins makes its cues.
