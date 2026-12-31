# ADR 80: The sound of a video has 48,000 samples a second

The speech, the music, the mix, the saved sound and the MP4 file have one rate: 48 kHz. So a video keeps all that a person can hear of a good voice. It is the highest rate of Opus and the usual rate of a video file, and a sound of 44.1 kHz loses nothing that a person can hear.

## The rate of the video and the rate of a source

| Rate | Name in the code | Who has it |
| --- | --- | --- |
| 48 kHz | `aula_timing::SAMPLE_RATE` | Each time and each sound of a video |
| 24 or 48 kHz | `aula_voice_tts::Rate` | A voice of aula: its weight file has the rate of its model |
| 24 kHz | `aula_sound::music::STEM_RATE` | The files of the music on [the asset host](38-asset-host.md) |
| Its own | The header of its WAV file | [A speech server](../contracts/speech-server.md#the-sample-rate) |

- **aula changes the rate of a source one time**, when the sound comes in, with [one filter](../../crates/aula-sound/src/resample.rs). After that, no code knows the rate of the source. A source at 48 kHz does not change.
- **The player changes the sound of the video to the rate of the device**, with the same filter. When the device has 48 kHz, the sound does not change.
- **The clip of an `embed` does not use this filter.** In the MP4 file, ffmpeg changes its sound to 48 kHz. In the player, the browser plays the clip.
- **The times of a voice of aula come from the sound of its model**, and are then exact times at 48 kHz. So the rate of the video does not move a word.
- A higher rate cannot give back what a source does not have. The music and a voice at 24 kHz have nothing above 12 kHz.

## The cost

The final sound has the same size as at 24 kHz, because its bitrate is constant. The mix of a chapter needs two times the memory. The player of a video whose sentences the browser speaks also keeps the loops of the music at 48 kHz.
