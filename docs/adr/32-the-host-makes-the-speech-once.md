# ADR 32. The host makes the speech of a site once

## Decision

`aula build` records the text of each sentence. The host combines it with each prebuilt voice of its video: this gives the name of each speech ([ADR 59](59-speech-is-one-sentence.md)). See [Build and play](../contracts/build-play.md) for the hash, the command, the host data and the player rules.

aula-cloud looks in its stored files first. For the missing sentences only, it runs `aula narrate`, with the aula that the repository installed. With no missing sentence, it does not run.

`aula narrate` speaks a voice of aula itself. For another voice, it asks the host for the speech of one sentence at a time, and the host chooses the model and speaker by the voice id. A failure of the speech fails the build.

aula-cloud stores the speech of a sentence at most about a second after it is made. A build that fails or stops keeps what it made, and the next build makes only the other sentences.

The install keeps each speech at `aula-speech/<speech>` forever, unless it [loses the volume `builds`](46-cloud-server.md#the-built-videos-have-no-backup). The first write wins. Then `aula mix` makes the final sound of each chapter from the speech and the music, and the player plays only that sound. The narrators of a video are in its source (`theme.narration`): a change of them is a new commit.

## A site of `aula build`

`aula build --prebuilt` makes the speech one time too, on the computer of the author. It runs the steps of a host in one command, with the same code ([ADR 63](63-aula-build-and-aula-cloud-share-each-step.md)). It keeps the speech in the asset cache, as `aula export` does. The site has only the final sounds, in `aula-mix/`.

The player of such a site is [prebuilt](64-a-player-is-dynamic-or-prebuilt.md).

## The speech service

`aula narrate` runs no code of the repository. It gets the speech from a port of the server's container that is open only while it runs. The code of a repository runs in `aula build` and `aula mix`, which can send a request only to the app ([ADR 45](45-files-of-the-cli-and-the-cloud.md)). Thus it cannot make free speech, and it cannot store audio.

## Why

A speech server can give different samples on two calls. Keeping the samples and their word times together gives each viewer the same result and lets commits share unchanged sentences. Playback asks for no speech of a sentence.
