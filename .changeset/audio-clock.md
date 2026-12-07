---
"@beff/aula-cli": patch
---

The web player has no clicks in the sound. The sound is the clock of the video: the picture, the caption and the time follow the audio that the speaker plays, and a late frame skips to it. A chapter plays as one timeline of blocks: when a cue is spoken, the new speech continues the scheduled audio at its first sample, with no cross-fade over the audio that plays. The audio context plays at the rate of the mix (24 kHz) with the "playback" latency, so a busy page does not make a gap.
