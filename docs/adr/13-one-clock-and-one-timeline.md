# ADR 13: The engine has the one clock and the one timeline

## Context

The engine places the narration: it adds the waits of a chapter and it gives the frame of each sample. TypeScript did the same arithmetic again: the waits in 4 places, the pause of a sentence, the frame of a sample in 5 places, and the chapter starts in 4 sums ([#1644](https://github.com/lucasavila00/aula/issues/1644)). The copies rounded in different ways: a pause with `round` or with `floor`, and a frame with ties up or with ties to even. At 24 kHz and 60 fps, the two frame rules give frames that are one apart for a sample with `sample mod 400 == 200`.

## Decision

1. **A time is an audio sample. A picture is a frame.** `Clock { rate, fps }` (`crates/aula-stage/src/clock.rs`) is the only code that multiplies or divides by the rate or the fps. It rounds to the nearest, with ties to even (`samples`, `frame`, `sample`, `frames`). Only the frames of a clip are rounded up (`cover`), so a file is not cut.

2. **The engine makes the timeline of a chapter and of a video.** `Chapter::timeline()` gives the length of a chapter with every wait, the narration on the clock of the picture, the place of each cue and of each clip. One WIT function, `video-timeline(chapters, fps)`, gives a `timed-video`: the start of each chapter on the frame grid, the frame of the scene for each video frame, and the cues, the clips and the captions in video time. A chapter that is not drawn goes in as its estimate.

3. **TypeScript does no time arithmetic.** It gives the engine the audio and the script, and it writes or plays the result. A time that a shell compares with a clock in seconds crosses WIT as `time { sample, seconds }`: Rust makes `seconds`. No wait crosses WIT.

4. **The pace of a cue is in the engine** (`crates/aula-script/src/pace.rs`): the sound of each sentence, the margins, the fades and the pauses. The pause of a sentence and the pause of a cue have the same samples for the same seconds.

5. **The play head stays in the player.** The position, the speed, a seek and the samples of the sound device are playback, not the timeline.

## Rejected options

- **Keep the TypeScript copies, with a parity test for each:** a test finds a difference only for the cases that it has. Each new caller adds a copy.
- **One TypeScript module for the clock:** the engine draws on its own clock, so there are still two clocks, in two languages.
- **Times in seconds in WIT:** each reader then rounds to a sample or to a frame again, with its own rule.
- **A timeline for each use (the export, the player, the SRT):** this is the state before this ADR. Only one of the four sums was on the frame grid.

## Consequences

The export, the player, the transcript, the SRT and the captions read the same call, so they agree to the sample. A new use of a time reads the timeline; it does not add lengths or divide by a rate. A new rounding rule is a method of `Clock`. The word times from the phone durations stay in TypeScript ([ADR 03](./03-voices.md), decision 4): they are an input of the timeline.
