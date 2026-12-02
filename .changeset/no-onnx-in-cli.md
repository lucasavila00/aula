---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The CLI has no native inference code. `onnxruntime-node` is no longer a dependency of `@beff/aula-cli`, so the install has no install script and does not download the 245 MB NuGet package of CUDA providers on Linux x86-64. The install is approximately 290 MB smaller on each platform.

- The CLI's narrator depends on the machine. On Apple Silicon, it is Kokoro v1.0 (`bf_emma`) on MLX, as before. On other machines (Linux, Intel Macs, Windows), it is tiny-voca (`M2`) on the WebAssembly build of ONNX Runtime Web, which is in the CLI bundle. tiny-voca needs no Python and downloads approximately 29 MB on first use. Kokoro on the CPU is removed.
- On Apple Silicon, Kokoro's clock (`time`, for `preview`, `timeline` and the `aula web` server) runs on MLX: the model stops after its duration predictor. The duration predictor file (56 MB, `~/.cache/aula/models/kokoro-v1.0-durations/`) is no longer used, and you can delete that folder. The Kokoro ONNX model in `~/.cache/aula/models/kokoro-v1.0-timestamped/` is also no longer used by the CLI: only its tokenizer and voice are read.
- The web app's narrator of the `aula web` server is now "The narrator of this computer": Kokoro on Apple Silicon, else tiny-voca. The page narrates the cues of that narrator again one time, because its speech has a new key.
- tiny-voca in the CLI and in the browser run the same model call, so they give the same word times.
