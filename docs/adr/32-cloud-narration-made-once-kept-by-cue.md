# ADR 32. The narration step makes each cue once

## Decision

The site step records the words and timing inputs of each cue. The narration step combines them with each pre-narrator of its video. See [Build and play](../contracts/build-play.md) for the hash, command, host data and player rules.

The Worker checks R2 first. A fresh Container runs the CLI of the site for missing cues only. It has no repository. The CLI can speak a local voice or request one sentence at a time from the host. The host chooses the model and speaker by id. A provider failure fails the step.

The install keeps each finished cue at `aula-cue/<hash>` forever. The first write wins. A person who can push can change the narrators of a built video and run only narration. The host serves the last successful picks until the new run passes.

## Why

A provider can give different samples on two calls. Keeping the samples and their word times together gives each viewer the same result and lets commits share unchanged cues. Playback makes no provider calls.

Each site has its own version of the cue code. A Worker can run only the WebAssembly modules deployed with it. A separate Container lets the host run the version the site pins without giving the speech service to repository code.
