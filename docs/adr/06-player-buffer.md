# ADR 06: Player buffer

## Context

Each page plays saved scenes, which are small. Its sound is [dynamic or prebuilt](64-a-player-is-dynamic-or-prebuilt.md). A prebuilt page loads the final sound, which is small for each second but large for a full chapter. A dynamic page speaks it, and the voice can be slower than the speed of the viewer.

## Decision

### Both sounds

1. **One start rule: 2 s ready.** The player plays when 2 s after the position are ready, across chapter edges. It holds when fewer are ready. The same rule applies after a pick of a voice, after a seek and in a title card.

2. **An error stops the page.** When a file does not load or the voice stops, the page shows the error screen. It never waits with no end.

3. **The window is 60 seconds each way.** The player gets the next 60 seconds of the video, also over the end of a chapter. It keeps the last 60 seconds, and drops the rest.

### A prebuilt sound

The player loads each scene and each picture as one file, and the final sound in parts, by range requests. The numbers are constants, not settings.

| What | Rule |
| --- | --- |
| A request | One scene, one picture, or at most 10 seconds of the sound of one chapter: 120,000 bytes. At most 2 requests are in work. |
| The order | The scene of a chapter and its pictures come before its sound. A chapter can play when the three are there. |
| The start | The player reads the answer as a stream. It plays when the first 2 s are there, and does not wait for the end of the answer. |
| A seek | The scene, the pictures and the sound at the new place are first. The sound starts 0.2 to 0.4 seconds before the place, for [the decoder](../contracts/build-play.md#the-file-of-a-final-sound). A request that has none of the first missing parts stops. |
| The end of a chapter | The music that goes on after a chapter is at the end of its file. The player adds it to the start of the next chapter. |
| Another speed or sample rate | The player makes its sound again from the loaded parts, with no request. |

The rules of the window are in [`loader.rs`](../../crates/aula-stage/src/loader.rs). It takes a list of files or parts of files, each with its place in the video, and knows nothing of sound. [`saved.rs`](../../crates/aula-stage/src/saved.rs) makes the sound of the player from the loaded parts. An edge of a part, of a request or of a chapter changes no sample.

The final sound is Opus, and one Rust library encodes and decodes it: [`opus-pure`](https://github.com/stephenberry/opus-pure). The encoder is native code of the `aula` program, and the decoder is in the module of the sampler, which each prebuilt page loads. So each browser has the same decoder.

| Not chosen | Why |
| --- | --- |
| `AudioDecoder` of WebCodecs | Safari has it from version 26, and Firefox for Android does not have it. |
| `decodeAudioData` | A worker does not have it. |
| An Ogg file | It has a header on each page, and a time does not give a byte. |
| A variable bitrate | The player then needs an index of the packets. |

### A dynamic sound

| What | Rule |
| --- | --- |
| The unit | One sentence. The build saved its length, its place and the loudness of its cue, so each one has its sound, with the music, with no need of the others. |
| The order | The next sentence is the first one with no sound, from the position to 60 seconds after it. The scenes and the stems of the music load at the same time as the voice speaks. |
| A seek | The voice ends its sentence, and then takes the first missing one at the new place. |
| The start | The 2 s rule. A chapter is ready up to its first missing sentence, not only as a whole. |
| Another mix or speed | The player mixes again from the sentences that it has. It speaks nothing again. |

[`spoken.rs`](../../crates/aula-stage/src/spoken.rs) decides the next sentence and mixes. The mix is the same code as that of the final sound of the build.
