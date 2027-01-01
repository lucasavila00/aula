# ADR 13: aula has one clock and one timeline

Two copies of the same arithmetic can round in different ways.

## The clock

- A time of the narration is an audio sample.
- [`Clock`](../../crates/aula-timing/src/clock.rs) is the only code that goes between the samples, the seconds and the frames of the narration. It has one rounding rule.
- A scene is in seconds. Its starts and lengths are on a grid of 1/60 second (`FPS`).
- The sampler paints any time. So the player shows as many pictures in a second as the screen permits.

## The timeline

- Rust makes the timeline of a chapter and of a video, with each wait in it.
- The player, the export, the transcript, the SRT file and the captions read this one timeline. A caller adds no lengths and divides by no rate.

## The captions

- [One function](../../crates/aula-caption/src/captions.rs) puts the words in blocks, with their times. The player, the export and the SRT file show the same words at the same time.
- [One drawing](../../crates/aula-caption/README.md) of a block is for the player and for the export.
- The title on a chapter card breaks into two lines with the line break of the captions.
- The captions are not in the scene of a chapter. So a viewer can change their look.
