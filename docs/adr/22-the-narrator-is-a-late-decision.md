# ADR 22: The narrator is a late decision

## Context

A video is written one time, and any voice of aula can speak it. Voices differ: each has its own clocks and its own limits, such as the longest sentence that it speaks in one piece. If a check or a text rule depended on the voice, a change of voice at the end could fail a script that passed.

## Decision

### The rule

The narrator is chosen last, at the narration step. Nothing before that step depends on the voice: the script, the text rules and their limits, and the findings of `aula check` are the same for every voice.

Only the configuration check validates the ids and requires the initial narrator in the list. Neither field affects script checks, text rules, limits or predicted times.

A run can change its voice with no change to the video and no change to a check result.

### Where the voice is chosen

| Place | The voice |
| --- | --- |
| The video | `theme.narration.narrator` sets the initial voice, by default the voice of the language. `theme.narration.preNarrators` lists the voices a host prepares, by default only the initial voice. |
| `aula check`, `aula timeline`, `aula preview` | None. They have no `--voice`. |
| `aula export` | `--voice <id>`, else the initial voice. |
| The player (`aula web`, `aula site`) | The Narrator row of the settings menu: "Use initial", or one voice of the catalog. |

[ADR 03](03-voices.md) has the voices: their ids, their word times and what a new voice must do.

### One limit for all voices

A limit that differs between voices is one fixed value: the smallest that all the voices of aula support. No voice has its own limit, and no check reads the voice of the run.

`SENTENCE_WORDS` (`crates/aula-engine/src/sentences.rs`) is the most words of one sentence. It is the smallest of the limits of all the voices; today the Phonon models set it. A longer sentence is the error `sentence-too-long` for every voice, and `aula check` finds it with no voice loaded.

### A check that needs a time

Some checks need the time of a cue: the pace of a chapter, the seconds of `aula timeline`, the stills of `aula preview`. Such a check always uses the default voice of the language, because it is fast: its duration predictor gives the time of each word and makes no sound. It never uses the narrator of the run.

A threshold of such a check is one value that holds for all the voices of aula. The result is then valid for any narrator that is chosen later.

### An example

```sh
aula check                                 # No voice: the findings are the same for every voice.
aula export out.mp4                        # The initial voice speaks.
aula export out.mp4 --voice phonon/maeve   # Another voice speaks the same video. No check result changes.
```

## Rejected options

- **The voice as a setting of the video.** It ties a text that any voice can speak to one voice.
- **A limit for each voice.** A script that passes with one voice fails with another, and the check must know the voice.

## How to apply

- **A check or a text rule takes the language, never the voice.**
- **A check that needs a time uses the default voice of the language.** Choose its threshold so that it holds for every voice.
- **A command that runs before the narration step has no `--voice`.**
- **A new voice with a smaller limit lowers the one constant.** The limit then applies to every voice.

## Consequences

- A fixed limit is stricter than some voices need.
- The seconds of `aula check` and `aula timeline` are those of the default voice of the language. Another voice has its own clocks, so the length of a video can differ between two runs.
