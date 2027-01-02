---
"@beff/aula-cli": patch
"@beff/aula-voice": patch
---

The player shows its error screen when one of its workers does not start in 30 seconds. Before, the video stayed at "Loading the intro…" with no end when the request for the file of a worker got no answer. `loadVoice` of `@beff/aula-voice` rejects in the same case. The error names the file, and says to reload the page.
