---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The narrator uses aula-voice 0.2.6. Its sound head uses a window of 600 samples (25 ms), not 1,200. The shorter window removes the click where a stop meets a vowel (for example, "Rust engine" and "about eight"). The model is a little smaller (about 8.5 million parameters). The first narration downloads the new model (approximately 21 MB). The word times change a little.
