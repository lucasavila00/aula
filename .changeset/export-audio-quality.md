---
"@beff/aula-cli": minor
---

`aula export` encodes the audio as AAC-LC at 48 kHz, 256 kb/s, mono (#855). Before, it was AAC at 24 kHz and 128 kb/s, from 16-bit samples. The narration now goes to `ffmpeg` as 32-bit float samples, with no clipping and no rounding, and `ffmpeg` resamples it once to 48 kHz with a long filter. The sound of an `embed` clip is mixed at 48 kHz, so it keeps its sound above 12 kHz.
