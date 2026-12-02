---
"@beff/aula-cli": minor
---

The tiny-voca narrator runs on aula's own engine (aula-tts), in the CLI and in the web app. ONNX Runtime is gone:

- The CLI bundle has no ONNX Runtime Web and no copy of its 15 MB WebAssembly file.
- The web app does not download ONNX Runtime's WebAssembly file (15 MB, about 4 MB with gzip).
- The model is tiny-voca's weight file (20 MB), a release of aula-voice, pinned by URL and SHA-256. The CLI downloads it on first use into `~/.cache/aula/models/tiny-voca/`. The web app's build puts it in the site.
- The token lengths and the word times are the same as before: the same durations on all 264 model calls of the cues in `projects/`. The narrator id does not change, so the stored speech stays valid.
- The audio is the same on every run: the noise of the model comes from a fixed seed.
- `time` asks the engine for the token lengths only, with no vocoder, so it is faster.
