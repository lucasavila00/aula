---
"@beff/aula-cli": patch
---

Every narrator is first class. No narrator is "the reference".

- tiny-voca runs in the CLI too, on onnxruntime-node, with its own `time` and `speak`. Its first use downloads its two pinned files (29 MB) into `~/.cache/aula/models/tiny-voca/`, with a SHA-256 check. The commands still use Kokoro with the voice `bf_emma`.
- A test checks that every backend of one narrator gives the same word times: tiny-voca on the CPU and on WebAssembly, and Kokoro's duration predictor against the full model.
- The web app no longer says that the pacing of a narrator can differ from `aula check`.
