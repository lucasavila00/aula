# ADR 32. The narration makes each cue once

## Decision

`aula build` records the words and timing inputs of each cue. The narration combines them with each pre-narrator of its video. See [Build and play](../contracts/build-play.md) for the hash, the command, the host data and the player rules.

The Worker looks in R2 first. For the missing cues only, it runs `aula narrate` in the Container that made the site, with the aula that the repository installed. With no missing cue, it does not run. A build thus has one Container and one install.

`aula narrate` asks the host for the speech of one sentence at a time. The host chooses the model and speaker by the voice id. A provider failure fails the build.

The install keeps each finished cue at `aula-cue/<hash>` forever. The first write wins. The narrators of a video are in its source (`theme.narration`): a change of them is a new commit.

## The speech service

The Container runs code of the repository, and a process of that code can still run during the narration. The speech service gives it no free speech:

- The Container gets the address of the service only after the site is in R2.
- The service speaks only the voices and the exact sentences of the missing cues of this build.
- It speaks each sentence as many times as the missing cues have it. A Retry is a new build, with its own count.

The remaining risk: code of one repository can store wrong audio for a cue that is not in R2 yet, and another repository with the same cue then plays it.

## Why

A provider can give different samples on two calls. Keeping the samples and their word times together gives each viewer the same result and lets commits share unchanged cues. Playback makes no provider calls.

Each site has its own version of the cue code. A Worker can run only the WebAssembly modules deployed with it. The Container has the version that the site pins, already installed.
