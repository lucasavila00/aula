---
"@beff/aula-cli": patch
---

The Kokoro narrator of the CLI moves to the core. `@beff/aula-narration/node` has the download of the model files, the model call and the clock on ONNX Runtime's CPU provider, the protocol of the MLX runner and the answers of the narration API of `aula web`. `@beff/aula-narration` has the narration of a whole script and the WAV file. The CLI keeps only the I/O: the files, the download, the MLX child process and the output lines. Nothing that a user sees changes.
