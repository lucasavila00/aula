# ADR 06: Player buffer

## Context

A player is [dynamic or prebuilt](64-a-player-is-dynamic-or-prebuilt.md). A prebuilt player loads the scene of each chapter, which is small, and its final sound, which is small for each second but large for a full chapter.

A dynamic player plays a video while the build makes it. The narrator can be slower than real time, so the build must stay ahead of the position. A chapter is the unit of a drawing: the engine draws a chapter on the clocks of its cues, and the clock of a cue is its speech.

## Decision

### Both players

1. **One start rule: 2 s ready.** The player plays when 2 s after the position are ready, across chapter edges. It holds when fewer are ready. The same rule applies after a pick of a voice, after a seek and in a title card.

2. **A stopped build that the player waits for is an error.** When the build stops with less than 2 s ready after its place while the player waits there, the player throws, and the page shows the error screen. It never waits with no end.

### A prebuilt player

The player loads each scene and each picture as one file, and the final sound in parts, by range requests. The numbers are constants, not settings.

| What | Rule |
| --- | --- |
| A request | One scene, one picture, or at most 10 seconds of the sound of one chapter: 120,000 bytes. At most 2 requests are in work. |
| The order | The scene of a chapter and its pictures come before its sound. A chapter can play when the three are there. |
| The start | The player reads the answer as a stream. It plays when the first 2 s are there, and does not wait for the end of the answer. |
| While it plays | It loads the next 60 seconds of the video, also over the end of a chapter. |
| A seek | The scene, the pictures and the sound at the new place are first. The sound starts 0.2 to 0.4 seconds before the place, for [the decoder](../contracts/build-play.md#the-file-of-a-final-sound). A request that has none of the first missing parts stops. |
| Memory | It keeps the last 60 seconds, and drops the rest. |
| The end of a chapter | The music that goes on after a chapter is at the end of its file. The player adds it to the start of the next chapter. |
| Another speed or sample rate | The player makes its sound again from the loaded parts, with no request. |

The rules of the window are in [`loader.rs`](../../crates/aula-stage/src/loader.rs). It takes a list of files or parts of files, each with its place in the video, and knows nothing of sound. [`saved.rs`](../../crates/aula-stage/src/saved.rs) makes the sound of the player from the loaded parts. An edge of a part, of a request or of a chapter changes no sample.

The final sound is Opus, and one Rust library encodes and decodes it: [`opus-pure`](https://github.com/stephenberry/opus-pure). The encoder is in the engine, and the decoder is in the module of the sampler, which each prebuilt page loads. So each browser has the same decoder.

| Not chosen | Why |
| --- | --- |
| `AudioDecoder` of WebCodecs | Safari has it from version 26, and Firefox for Android does not have it. |
| `decodeAudioData` | A worker does not have it. |
| An Ogg file | It has a header on each page, and a time does not give a byte. |
| A variable bitrate | The player then needs an index of the packets. |

### A dynamic player

1. **All music first.** The music is a small, fast download, so the player loads all the music of the video before it starts. Then the 2 s rule applies.

2. **A chapter is all or nothing.** For every voice, the speech of a cue is one unit, its clock and its audio together: a cue has its speech or nothing. A chapter is drawn when all its cues have their speech; after that, it never needs the narrator again for this video and voice.

3. **Schedule narration by chapter deadline.** The [build](../../packages/aula-project/src/videos.ts) includes the current and next chapters and those whose first cue starts within 180 seconds. It estimates the remaining speech work from the voice's measured speed. The [scheduler](../../packages/aula-project/src/schedule.ts) allows twice that work and a 20 second lead for drawing, mixing and worker startup. It uses all available narration workers when a deadline is due or playback is paused. Distant chapters can use fewer workers and load fewer models.

   Drop drawings and mixes outside the window from 30 seconds behind to 180 seconds ahead. Keep each cue's speech and timing for the open video and voice. A seek back can redraw a chapter without another narration request.

## Consequences

The player and the build use one ready rule (`readyParts`). A new wait rule in the player must also be a rule of the build, or the player can wait for work that the build does not do.
