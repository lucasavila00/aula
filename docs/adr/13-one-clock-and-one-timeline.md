# ADR 13: The engine has the one clock and the one timeline

## Context

The engine places the narration: it adds the waits of a chapter and it gives the frame of each sample. Two copies of this arithmetic can round in different ways: a frame with ties up or with ties to even. At 24 kHz and 60 fps, the two frame rules give frames that are one apart for a sample with `sample mod 400 == 200`.

## Decision

1. **A time is an audio sample. A picture of a file is a frame.** `Clock { rate, fps }` (`crates/aula-stage/src/clock.rs`) is the only code that multiplies or divides by the rate or the fps. It rounds to the nearest, with ties to even (`samples`, `frame`, `sample`, `frames`). The frames of a clip are rounded up (`cover`), so a file is not cut.

2. **The engine makes the timeline of a chapter and of a video.** `Chapter::timeline()` gives the length of a chapter with every wait, the narration on the clock of the picture, the place of each cue and of each clip. One WIT function, `video-timeline(chapters, fps, language)`, gives a `timed-video`: the start of each chapter on the frame grid, the frame of the scene for each video frame, and the cues, the clips and the captions in video time. A chapter that is not drawn goes in as its estimate.

3. **TypeScript does no time arithmetic.** It gives the engine the audio and the script, and it writes or plays the result. A time that a shell compares with a clock in seconds crosses WIT as `time { sample, seconds }`: Rust makes `seconds`. The engine includes waits in the timeline. Callers must not add them again.

4. **The pace of a cue is in the engine** (`crates/aula-script/src/pace.rs`). It cuts the sound of each sentence, with its margins and its fades: this is the speech that aula stores. Later it puts the sentences of a cue together with the pauses between them. No pause is in the stored speech ([ADR 59](59-speech-is-one-sentence.md)). The pause of a sentence and the pause of a cue have the same samples for the same seconds.

5. **The play head stays in the player.** The position, the speed, a seek and the samples of the sound device are playback, not the timeline.

6. **A scene is in seconds, and the sampler paints any time.** The run of a chapter puts each start and each length on a grid of 1/60 second. The file of the scene has only seconds: its length, the start and the stop of each shape, the start of each part of a shape, the keys of the ambient motion and the start of each clock. A shape shows when `start <= time < stop`. The export, `aula preview` and `aula draw` ask for the time of a frame. The player asks for the time that the listener hears at each refresh of the screen, so the movement is as smooth as the screen permits: 60, 120 or 180 pictures in a second.

## Consequences

The export, the player, the transcript, the SRT and the captions read the same call, so they agree to the sample. A new use of a time reads the timeline; it does not add lengths or divide by a rate. A new rounding rule is a method of `Clock`.
