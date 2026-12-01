---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

`check`, `preview` and `timeline` use Kokoro's duration predictor as their clock, in place of the estimate of 17.4 characters a second. The predictor is the Kokoro model without its audio decoder: it gives the length of each phoneme, and aula gets the word times from these lengths, with no audio. The predicted word times differ from the real audio by median 0.08 seconds, maximum 0.29 seconds.

- The predictor (56 MB) downloads on first use into `~/.cache/aula/models/kokoro-v1.0-durations/`, from a release of aula, with a SHA-256 check. It runs on ONNX Runtime on the CPU on every machine. onnxruntime-node has an exact version (1.31.1).
- When the predictor cannot load, `check`, `preview` and `timeline` stop with the error. There is no other clock.
- `aula web` answers `POST /time`: the predicted clock of one text. The page uses it for each chapter until its audio is ready.
- The docs and SKILL.md say how far the predicted clock is from the audio, in place of "the pacing rules of check are approximate".
