"""Kokoro v1.0 on the Apple GPU with MLX: the model call of lonim's narration on Apple Silicon.

The Node CLI (src/kokoro.ts) runs this script with ``uv run`` and does all the rest of the
narration. It writes one JSON request per line on stdin: ``{"phonemes", "style", "speed"}``
(one batch of phonemes, the voice's 256 style floats). For each one this script prints one JSON
line: ``{"audio": <base64 of 32-bit little-endian floats>, "durations": [<frames per token,
the two pad tokens included>]}``, or ``{"error": <message>}``. It prints ``ready`` once the
model is loaded.
"""

import base64
import json
import sys
from pathlib import Path
from urllib.request import Request, urlopen

# The Kokoro v1.0 weights, converted for MLX, at a pinned revision.
WEIGHTS = "prince-canuma/Kokoro-82M"
REVISION = "e02c9eada7ce7416798af36b190a8a2dd2ecd566"
FILES = ("config.json", "kokoro-v1_0.safetensors")
# MLX keeps freed GPU buffers for reuse; cap them so an 8 GB Mac keeps room to spare.
CACHE_BYTES = 256 * 2**20


def download(url, destination):
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = Request(url, headers={"User-Agent": "lonim"})
    with urlopen(request, timeout=120) as response, temporary.open("wb") as output:
        expected = int(response.headers.get("Content-Length", "0"))
        while chunk := response.read(1 << 20):
            output.write(chunk)
    if expected and temporary.stat().st_size != expected:
        raise IOError(f"Incomplete download of {url}; run again to retry")
    temporary.replace(destination)


def main(folder):
    import mlx.core as mx
    import numpy as np
    from mlx_audio.tts.utils import load_model

    weights = Path(folder) / REVISION
    weights.mkdir(parents=True, exist_ok=True)
    for name in FILES:
        if not (weights / name).exists():
            print(f"Downloading {name} of Kokoro v1.0 for MLX", file=sys.stderr, flush=True)
            download(f"https://huggingface.co/{WEIGHTS}/resolve/{REVISION}/{name}", weights / name)
    mx.set_cache_limit(CACHE_BYTES)
    model = load_model(weights, model_type="kokoro")
    print("ready", flush=True)
    for line in sys.stdin:
        try:
            request = json.loads(line)
            style = mx.array(np.asarray(request["style"], dtype=np.float32).reshape(1, -1))
            output = model(request["phonemes"], style, request["speed"], return_output=True)
            audio = np.array(output.audio, dtype="<f4").ravel()
            durations = np.array(output.pred_dur).astype(np.int64).ravel().tolist()
            mx.clear_cache()
            answer = {"audio": base64.b64encode(audio.tobytes()).decode(), "durations": durations}
        except Exception as error:  # noqa: BLE001 - reported to the caller, which goes on
            answer = {"error": str(error)}
        print(json.dumps(answer), flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
