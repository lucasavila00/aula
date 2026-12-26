# ADR 22: The narrator is a late decision

## Context

A video is written one time, and any voice of aula can speak it. Voices differ: each has its own clocks and its own limits, such as the longest sentence that it speaks in one piece. If a check or a text rule depended on the voice, a change of voice at the end could fail a script that passed.

## Decision

### The rule

The narrator is chosen last, at the narration step. Nothing before that step depends on the voice: the script, the text rules and their limits, and the findings of `aula check` are the same for every voice.

The configuration check validates the ids and requires the initial narrator in the list. [Cloud videos](40-cloud-initial-narrator.md) start with a [cloud voice](../contracts/voices.md#the-cloud-voices). Neither field affects script checks, text rules, limits or predicted times.

A viewer of a prebuilt player can change the voice with no change to the video and no change to a check result.

### Where the voice is chosen

| Place | The voice |
| --- | --- |
| The video | `theme.narration.narrator` sets the initial voice, by default the voice of the language. `theme.narration.prebuiltVoices` lists the prebuilt voices: a host, or `aula build --prebuilt`, makes their speech. By default, it has only the initial voice. |
| `aula check`, `aula timeline`, `aula preview` | None. |
| A plain `aula build` | The live voice of the language: the site has its times. |
| `aula export` | The initial voice. It must be the [live voice](../contracts/voices.md#who-speaks-a-voice) of the language, or `--host-url` gives the speech. |
| The player | [The mode of the player](64-a-player-is-dynamic-or-prebuilt.md) gives it. A dynamic page has the live voice of the language. A prebuilt page offers the prebuilt voices in the Narrator row. |

A host makes the speech of the [prebuilt voices](32-the-host-makes-the-speech-once.md) that the source names. See [ADR 03](03-voices.md) for voice ids and word times.

### One limit for all voices

A limit that differs between voices is one fixed value: the smallest that all the voices of aula support. No voice has its own limit, and no check reads the voice of the run.

`SENTENCE_WORDS` (`crates/aula-site/src/catalog.rs`) is the most words of one sentence. It is the smallest of the limits of all the voices; today the voices of the speech server set it. A longer sentence is the error `sentence-too-long` for every voice, and `aula check` finds it with no voice loaded.

### A check that needs a time

Some checks need the time of a cue: the pace of a chapter, the seconds of `aula timeline`, the stills of `aula preview`. Such a check always uses the default voice of the language, because it is fast: its duration predictor gives the time of each word and makes no sound. It never uses the narrator of the run.

A threshold of such a check is one value that holds for all the voices of aula. The result is then valid for any narrator that is chosen later.

The actual length of a performance can differ from the predicted length.
