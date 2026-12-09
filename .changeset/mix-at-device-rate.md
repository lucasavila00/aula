---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The web player plays the sound at the rate of the device, with no resample by the browser or the system. Before, the player asked for an audio context at 24 kHz, the rate of the narration. Then the browser or the system resampled the sound to the device rate (48 kHz on most devices), with a short filter that cut near 10 kHz and rang. Now the player opens its audio context at the default rate, and the build mixes each chapter at that rate. The mixer resamples the narration and the music with the filter of `aula export` (swresample, 256 taps, Kaiser window): the web player and the export give the same sound. A sound at another rate than the audio context is an error.
