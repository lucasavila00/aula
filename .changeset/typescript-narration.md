---
"@beff/lonim-cli": minor
"@beff/lonim-narration": minor
---

Narration is one TypeScript pipeline, in the new package `@beff/lonim-narration`: text to phonemes, batching, pauses, word times and the narration of the script. `lonim narrate`, `lonim build`, the `POST /speak` route of `lonim web` and the web app use it.

- The model is Kokoro v1.0 from `onnx-community/Kokoro-82M-v1.0-ONNX-timestamped` (pinned revision), with the `bf_emma` voice. The first narration downloads it into `models/kokoro-v1.0-timestamped/` in lonim's user cache folder.
- On Apple Silicon, the model runs on the GPU with MLX. Python (`uv`) runs only the model call (`narration/kokoro_mlx.py`).
- On other machines, the model runs in Node on the CPU (onnxruntime-node), and narration needs no Python and no `uv`.
- `narrate.py`, `align.py` and the Python tests are removed. The reproducibility test is a Vitest test.
- Narrations differ slightly from the old ones: word times move by up to 0.09 seconds. Old narrations stay valid. Narrate again to get the new audio.
