# ADR 63: `aula build` and aula-cloud share the code of each step

## Decision

Each step that makes a playable video has one implementation: the site, the list of the missing speech, the speech, the times of the paragraphs, the saved scenes and the final sound. The `aula` command and aula-cloud both call it.

An option of `aula build` that does the work of aula-cloud, such as `--prebuilt` ([#2905](https://github.com/lucasavila00/aula/issues/2905)), is only a front end. It runs the same steps, one after the other, in one command. It has no code of its own for a step. A plain `aula build` stores no speech and no final sound: it measures each sentence, and saves the scenes and the times.

The player also has one code path. It gets the same data, of the same Rust types (`crates/aula-contract`), from a site and from an install.

A step draws a chapter one time for one clock, and gives its answers to the next step as a value. The check draws on the predicted clock: its findings, its snapshot and the thumbnail come from that one drawing. The step that saves the scenes draws on the clock of each voice.

## What can be different

| | `aula build` | aula-cloud |
| --- | --- | --- |
| How the steps start | One command | One command for each step |
| Where the files are stored | The asset cache, and the site | The bucket and the volumes of the install |
| Who speaks a voice | The computer of the author | The CLI, or the speech server of the install |

aula-cloud keeps a command for each step because `aula build` runs the code of the video, and that code must not reach the speech server ([ADR 32](32-the-host-makes-the-speech-once.md#the-speech-service)). On their own computer, the author trusts that code.

## Why

With two implementations, a video can sound or play differently on a site and on aula-cloud, and each fix must be made two times. With one, a test of a step is a test for the two.

## Consequences

- A step that only aula-cloud has today moves to a crate that the CLI can also call, before the CLI gets the option for it.
- The names and the bytes of the files are the same in the two, when the same program makes them on the same kind of CPU. Another kind of CPU rounds the samples of a voice and the encoded sound in another way.
