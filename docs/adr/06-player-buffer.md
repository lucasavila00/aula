# ADR 06: The player starts with 2 seconds, and an error stops the page

These rules are for [a dynamic and a prebuilt sound](64-a-player-is-dynamic-or-prebuilt.md):

1. **One start rule.** The player plays when the 2 seconds after the position are ready, also over the end of a chapter. It holds when they are not. The rule is the same after a seek, after a pick of a voice and in the intro.
2. **An error stops the page.** When a file does not load, a worker does not start in 30 seconds or the voice stops, the page shows the error screen. It does not try again, and it never waits with no end. Only [a new version of the site](43-a-new-version-loads-in-full.md) loads the page again.
3. **One exception: a clip.** When a clip of a video does not load, its video shows a line with the name of the file, and the page continues.
4. **The player loads 60 seconds after the position, and keeps 60 seconds before it.**
5. **The sound moves the player.** While it plays, the audio element tells its time about four times a second. Each time, the player moves its position, asks for more sound, holds when the sound is late, and ends at the end of the video. An animation frame only draws the position. So a video plays to its end in a hidden tab, which has no animation frames.
6. The numbers are constants, not settings. [`aula-sampler`](../../crates/aula-sampler/src/loader.rs) has them.

## A prebuilt sound

- The player loads the final sound in parts, by range requests, and plays while an answer comes.
- The sound is Opus with a constant bitrate, so a time gives a byte with no index.
- One Rust library encodes and decodes it. A browser can have no decoder of its own that works in a worker.

## A dynamic sound

The unit is one sentence. The build saved its length, and the levels of each paragraph that the music needs. So a sentence can play, with its music, before the next one is there.
