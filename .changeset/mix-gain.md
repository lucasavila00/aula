---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The audio of a video is 2 dB lower: the narration and the music go down by the same amount, so the balance does not change. The narrator speaks at about -20 LUFS, and its loud vowels have peaks up to +0.4 dBTP. Now the true peak of a video is -1 dBTP or lower, and its loudness is about -22 LUFS. The export and the web app keep the same samples. The API does not change.
