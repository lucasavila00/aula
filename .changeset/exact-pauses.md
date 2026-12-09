---
"@beff/aula": minor
---

The pauses of the narration are the set values, for every voice (#1009). A pause is the time from the last sound of one speech to the first sound of the next. Each voice cuts the silence before its first sound and after its last sound, and aula puts all the silence.

- `defineProject` and `defineSeries` have two new optional fields. `pauseBetweenParagraphsSeconds` (default 2.0) is the pause between two paragraphs. `pauseBetweenSentencesSeconds` (default 1.0) is the pause between two sentences of a paragraph. A video uses its own value, then the value of the nearest series, then the default. A value below 0, or a value that is not a finite number, is the error `pause-invalid` at the define call.
- The fixed pauses are 0.5 s longer: 1.7 s after the title, 1.5 s after a heading, and at least 2.0 s at the end of a chapter. The card still docks inside them.
- All voices use one path: a voice makes the audio of each sentence, and aula cuts each sentence to its sound (the first to the last 10 ms frame above -40 dBFS) and puts the set pause between them. The clock of a cue (`time`) is its speech without the samples, for each voice. So `aula check`, `aula preview` and `aula timeline` now make the speech of each cue too, and take longer.
- A video is longer than before: about 1 s more for each paragraph, and about 0.5 s more for each sentence.
