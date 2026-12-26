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
| Each voice, with its audio | From the first 10 ms of its audio above -40 dBFS to the last 10 ms above -50 dBFS |
| A voice of aula, with no audio | From 25 ms after the start of its first token to 25 ms after the end of its last one |

The level at the end is lower, because the last sound of a word fades: a person hears it after it is below -40 dBFS.

## The two clocks

What a person watches has its times from the audio. What only checks a video has its times from the predicted lengths, because that is fast.

| Command | The times come from |
| --- | --- |
| `aula build`, `aula export`, `aula narrate` and `aula mix` | The audio of each sentence. The player has these times: it makes none |
| `aula check`, `aula timeline`, `aula preview`, and the check in `aula build` and `aula export` | The predicted lengths of the tokens, with no audio |

A voice of aula decides the length of each token before it makes the audio, but the sound does not start and end exactly where the lengths say. In 67 sentences, the start of the sound differs by at most 0.05 s, and the length of a sentence by at most 0.17 s. So a finding can say 2 s where the video has 2.1 s. Each clock always gives the same result for the same source: `aula check` and `aula build` have the same findings.

In the audio, the first word of a sentence starts where the sound starts. A word inside a sentence has no silence before it, so its level does not show its start. It has its predicted place in the audio. It does not move with the start of the sentence: in 451 new sentences, the error of that start had no relation to the error of the words after it.

No code compares the two clocks or uses one for the other. The cache keeps them apart: `aula-speech/` has the speech with its times, and `aula-times/` has the predicted times.

A plain `aula build` speaks each sentence one time, measures it and drops the audio. `aula-measured/` of the cache keeps the result for each cue: its loudness, the time of each word, and for each sentence the tokens, their lengths and the place of the sound in the audio. The browser speaks the same tokens to the same lengths, and cuts the audio at the same place.

## The tokens of a sound

The tokens of a sound are its phoneme, the stress marks before it and the tilde after it: the voice gives a part of the sound to each of them. A predicted word starts at the first token of its first sound. The 25 ms are 2 frames of the model: the voice starts the first token before its sound, and the last sound goes on after its token.

## The cache number

Each voice starts at 1. A person adds 1 when all the speech of the voice must be made again, for example because the voice became better or its cut changed. Nothing changes the number automatically. The speech of the other voices stays.

The times of `aula check` are those of the default voice of the language. They have the name of the speech of that voice, so its cache number makes them again too.

## Why

A name that has a setting or a version makes the same sound again when only the setting or the version changes. A speech server can then also give other samples for the same text. With one sentence as the unit, a change of one sentence makes one sentence, and a new pause makes none.

The language is in the name because one voice can have a different model for each language.

## Consequences

- There are more files, and each one is smaller: it has no silence of a pause.
- When a new aula reads a word in another way, the stored speech keeps the old reading until the cache number of the voice changes.
