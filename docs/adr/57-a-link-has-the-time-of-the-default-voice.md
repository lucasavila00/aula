# ADR 57: a link has the time of the default voice

## Context

Each voice speaks at its own speed, and a viewer can pick another narrator and other pauses. So one sentence starts at a different second for different viewers. A link, a comment and a list of changes need one time that is the same for all of them.

## Decision

A video has two clocks:

| Clock | What it is | Where it is used |
| --- | --- | --- |
| The link clock | The predicted times of the default voice of the language ([ADR 22](22-the-narrator-is-a-late-decision.md)), with the pauses of the video. For English, the voice is aula/george. | Everywhere outside the player: a link (`?t=`), a comment, a thread, the list of changes, the chapters, the text of the MCP tools |
| The player clock | The real times of the narrator and the pauses that the viewer has now | Only in the player: its clock, its seek bar, its captions |

The rules:

1. A link always has a time of the link clock. The narrator of the video and the narrator of the viewer do not change it.
2. A time of the player clock never leaves the player. The player tells the page the sentence, and the page shows the time of that sentence on the link clock.
3. The change from one clock to the other goes through the sentence, and only when a person goes to a time. The sentence at `t` on the link clock is the last one that starts at or before `t`. The player goes to the start of that sentence on its own clock.

## Example

Sentence 2 of chapter 3 starts at 250.6 on the link clock. The link is `?t=250.6` for every viewer.

| The viewer hears | The player starts at |
| --- | --- |
| aula/george | 251.4 |
| A faster voice | 243.0 |
| A slower voice | 261.2 |

Each viewer hears the start of the same sentence.

## Why

- The link clock needs no audio and no choice of a voice. Each build has it.
- A link continues to be correct when the video or the viewer changes the narrator.
- Two persons who speak about "4:10" speak about the same sentence.

## Consequences

- The time of a link and the clock of the player can differ, also with aula/george, because the link clock is a prediction. This is correct, and it is not a defect.
- A test compares the sentence, not the two times.
- A link goes to the start of a sentence, not to a moment in it.
