# ADR 59: Speech is one sentence, and the timeline places it

## Decision

A voice makes the sound of one sentence. The key of that sound has only what the voice reads: the voice with its cache number, the language and the text. The engine adds each silence between two sounds when it puts a cue or a chapter together. No pause, position, setting or version of aula is a part of speech or of its key. Speech that is stored is not made again, until a person changes the cache number of the voice.

| Part | Where it is |
| --- | --- |
| The stored speech | One file for each sentence: its samples, and the sample where each word starts ([the form](../../crates/aula-contract/src/lib.rs)) |
| Its name | `speech_hash` of `crates/aula-contract`, for each voice and each store |
| The pauses in a cue | `pace_cue` of `crates/aula-script/src/pace.rs`: the only code where a pause meets samples |
| The cache number | `cache` of the voice in the [catalogue](../../crates/aula-site/src/catalog.rs) |

aula-cloud and the asset cache of the CLI have the same speech with the same names. A page has no name of a speech: a prebuilt one plays [the final sound of each chapter](64-a-player-is-dynamic-or-prebuilt.md), and a dynamic one makes the speech of each sentence from its saved tokens.

## The cut

The speech of a sentence is its sound, with 0.15 s before it and 0.2 s after it. The voice decides where the sound is:

| Voice | The sound of the sentence |
| --- | --- |
| A voice of aula | From 25 ms after the start of its first token to 25 ms after the end of its last one |
| A voice of the speech server | From the first to the last 10 ms of its audio above -40 dBFS |

A voice of aula decides the length of each token before it makes the audio. So the length of a sentence and the time of each word are known with no audio, and they are those of the audio, to the sample. `aula check` uses them.

The tokens of a sound are its phoneme, the stress marks before it and the tilde after it: the voice gives a part of the sound to each of them. A word starts at the first token of its first sound. The 25 ms are 2 frames of the model: the voice starts the first token before its sound, and the last sound goes on after its token.

## The cache number

Each voice starts at 1. A person adds 1 when all the speech of the voice must be made again, for example because the voice became better or its cut changed. Nothing changes the number automatically. The speech of the other voices stays.

The times of `aula check` are those of the default voice of the language. They have the name of the speech of that voice, so its cache number makes them again too.

## Why

A name that has a setting or a version makes the same sound again when only the setting or the version changes. A speech server can then also give other samples for the same text. With one sentence as the unit, a change of one sentence makes one sentence, and a new pause makes none.

The language is in the name because one voice can have a different model for each language.

## Consequences

- There are more files, and each one is smaller: it has no silence of a pause.
- When a new aula reads a word in another way, the stored speech keeps the old reading until the cache number of the voice changes.
