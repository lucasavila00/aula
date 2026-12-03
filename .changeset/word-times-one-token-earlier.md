---
"@beff/aula-cli": patch
---

The word times of the narrator are about 45 ms earlier, and the last word of a call ends at its last sound. aula-voice's token lengths are one token late against its audio, as Kokoro's are: the frames of a token hold the sound of the next token. Before, each word started about 45 ms late, and the last word of a call ended about 0.55 s late (in the pause after it). Now each phoneme gets the frames of the token before it, and the first phoneme starts 3 frames before the first pad ends. A forced aligner (MMS_FA) on 200 clips gives a median start error of -2 ms and a median end error of +5 ms (before: +43 ms and +45 ms). The audio does not change. Refer to aula-voice issue #70.
