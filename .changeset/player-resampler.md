---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The player resamples the sound correctly when the browser does not give an audio context at 24 kHz, the rate of the mix. Before, the player then drew a line between two samples. That left an image of the top of the speech at about 11 dB under it (for example, a sound at 11 kHz also played at 13 kHz). Now the player uses a band-limited filter (a Kaiser-windowed sinc of 128 taps): the speech up to 11 kHz stays, and its images are more than 90 dB down. Chromium, Firefox and WebKit give a context at 24 kHz, so this path is used only by a browser that refuses that rate.
