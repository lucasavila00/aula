"""Narrate an English Markdown article locally with Kokoro.

On Apple Silicon, Kokoro runs on the GPU with MLX, about four times faster than on the
CPU. Elsewhere, and in the reproducibility test, it runs on ONNX Runtime's CPU
provider, the reproducible reference. Both paths share kokoro-onnx's phonemizer,
batching, pauses and phoneme timings; only the model inference differs.
"""

import importlib.util
import json
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
from datetime import datetime, timezone
from importlib.metadata import version
from pathlib import Path
from urllib.request import Request, urlopen

from align import WORD_TIMINGS, word_timings
from heavy import job
from timing import Progress

MODEL = "hexgrad/Kokoro-82M"
RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"
VOICE = "bf_emma"
LANGUAGE = "en-gb"
SAMPLE_RATE = 24000
SETTINGS = {
    "model": MODEL,
    "model_release": RELEASE,
    "model_file": "kokoro-v1.0.onnx",
    "voices_file": "voices-v1.0.bin",
    "precision": "float32",
    "voice": VOICE,
    "language": LANGUAGE,
    "speed": 1.0,
    "sample_rate": SAMPLE_RATE,
}
# The same Kokoro v1.0 weights, converted for MLX, at a pinned revision.
MLX_WEIGHTS = "prince-canuma/Kokoro-82M"
MLX_REVISION = "e02c9eada7ce7416798af36b190a8a2dd2ecd566"
MLX_FILES = ("config.json", "kokoro-v1_0.safetensors")
# MLX keeps freed GPU buffers for reuse; cap them so an 8 GB Mac keeps room to spare.
MLX_CACHE_BYTES = 256 * 2**20

CACHE_ROOT = Path(".cache/lonim")


def slug(text):
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-") or "untitled"


def download(url, destination):
    temporary = destination.with_suffix(destination.suffix + ".part")
    request = Request(url, headers={"User-Agent": "lonim-narrate"})
    with urlopen(request, timeout=120) as response, temporary.open("wb") as output:
        expected = int(response.headers.get("Content-Length", "0"))
        shutil.copyfileobj(response, output)
    if expected and temporary.stat().st_size != expected:
        raise IOError(f"Incomplete download of {url}; run again to retry")
    temporary.replace(destination)


def model_directory():
    directory = CACHE_ROOT / "models/kokoro-v1.0"
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def spoken_blocks(markdown, readings=None):
    """Keep prose, headings and link labels. Remove Markdown syntax and link URLs."""
    from markdown_it import MarkdownIt

    readings = {" ".join(key.split()): value for key, value in (readings or {}).items()}
    inline_math = []

    def read_math(latex):
        key = " ".join(latex.split())
        if key not in readings:
            raise ValueError(f"Add an explicit spoken reading for math: {key}")
        return readings[key]

    original = markdown

    def replace_inline(match):
        latex = match.group(1)
        speech = read_math(latex)
        inline_math.append(
            {
                "latex": latex,
                "speech": speech,
                "source_line": original[: match.start()].count("\n") + 1,
            }
        )
        return speech

    markdown = re.sub(r"\$`([^`]+)`\$", replace_inline, markdown)
    blocks = []
    containers = []
    table_row = None
    table_columns = []
    tokens = MarkdownIt().enable("table").parse(markdown)
    for index, token in enumerate(tokens):
        if token.nesting == 1:
            containers.append(token.type)
        elif token.nesting == -1:
            containers.pop()
        if token.type == "fence" and token.info.strip() == "math":
            blocks.append(
                {
                    "text": read_math(token.content),
                    "latex": token.content.strip(),
                    "heading": False,
                    "heading_level": 0,
                    "kind": "equation",
                    "source_line": token.map[0] + 1,
                    "source_end_line": token.map[1],
                }
            )
            continue
        if token.type == "tr_open":
            table_row = {
                "cells": [],
                "header": "thead_open" in containers,
                "source_line": token.map[0] + 1,
                "source_end_line": token.map[1],
            }
        elif token.type == "tr_close":
            if table_row["header"]:
                table_columns = table_row["cells"]
            cells = table_row["cells"]
            text = (
                ". ".join(cells) if table_row["header"] else cells[0] + ": " + "; ".join(cells[1:])
            )
            if text[-1] not in ".!?":
                text += "."
            blocks.append(
                {
                    "text": text,
                    "heading": False,
                    "heading_level": 0,
                    "kind": "table_header" if table_row["header"] else "table_row",
                    "source_line": table_row["source_line"],
                    "source_end_line": table_row["source_end_line"],
                    "cells": cells,
                    "columns": table_columns,
                }
            )
            table_row = None
        if token.type != "inline":
            continue
        text = "".join(
            child.content
            if child.type in {"text", "code_inline"}
            else " "
            if child.type in {"softbreak", "hardbreak"}
            else ""
            for child in token.children or []
        )
        text = " ".join(text.split())
        if table_row is not None:
            table_row["cells"].append(text)
            continue
        if not text:
            continue
        heading = tokens[index - 1].type == "heading_open"
        if heading and text[-1] not in ".!?":
            text += "."
        level = int(tokens[index - 1].tag[1:]) if heading else 0
        kind = (
            "title"
            if level == 1
            else "heading"
            if heading
            else "list_item"
            if "list_item_open" in containers
            else "paragraph"
        )
        blocks.append(
            {
                "text": text,
                "heading": heading,
                "heading_level": level,
                "kind": kind,
                "source_line": token.map[0] + 1,
                "source_end_line": token.map[1],
                **(
                    {
                        "inline_math": [
                            math
                            for math in inline_math
                            if token.map[0] < math["source_line"] <= token.map[1]
                        ]
                    }
                    if any(
                        token.map[0] < math["source_line"] <= token.map[1] for math in inline_math
                    )
                    else {}
                ),
            }
        )
    if not blocks:
        raise ValueError("The Markdown file contains no speakable text")
    return blocks


def source_blocks(source, path=None):
    """Speakable blocks of ``source``, with math readings from ``path`` (by default
    ``narration-readings/<stem>.json``)."""
    path = Path(path or Path("narration-readings") / (source.stem + ".json"))
    readings = {}
    if path.exists():
        data = json.loads(path.read_text())
        readings.update(data.get("inline", {}))
        readings.update({entry["latex"]: entry["speech"] for entry in data.get("equations", [])})
    try:
        return spoken_blocks(source.read_text(encoding="utf-8"), readings)
    except ValueError as error:
        raise ValueError(f"{error}. Edit {path}") from error


def model_files(cache):
    for filename in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
        path = cache / filename
        if not path.exists():
            print(f"Downloading {filename}", flush=True)
            download(f"{RELEASE}/{filename}", path)


def load_model(cache):
    """Kokoro on ONNX Runtime's CPU provider: the reproducible reference."""
    import onnxruntime as ort
    from kokoro_onnx import Kokoro

    model_files(cache)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(
        str(cache / "kokoro-v1.0.onnx"),
        sess_options=options,
        providers=["CPUExecutionProvider"],
    )
    return Kokoro.from_session(session, str(cache / "voices-v1.0.bin"))


def mlx_available():
    return (
        sys.platform == "darwin"
        and platform.machine() == "arm64"
        and importlib.util.find_spec("mlx_audio") is not None
    )


class _NoSession:
    """kokoro-onnx reads only input and output names from a session."""

    def __init__(self, model_path):
        self._model_path = model_path

    def get_inputs(self):
        return []

    def get_outputs(self):
        return []


def mlx_kokoro(vocab, run, cache, clear_cache):
    """kokoro-onnx with its inference replaced by ``run(phonemes, style, speed)``.

    ``run`` returns the MLX model's output: audio and predicted frame durations per
    token. The voice styles still come from voices-v1.0.bin, and the durations give the
    same phoneme timings as the ONNX export's duration output.
    """
    import numpy as np
    from kokoro_onnx import Kokoro

    kokoro = Kokoro.from_session(
        _NoSession(str(cache / "kokoro-v1.0.onnx")),
        str(cache / "voices-v1.0.bin"),
        vocab_config={"vocab": dict(vocab)},
    )
    phonemes = {index: phoneme for phoneme, index in vocab.items()}

    def infer(tokens, style, speed):
        output = run(
            "".join(phonemes[token] for token in tokens),
            np.asarray(style, dtype=np.float32).reshape(1, -1),
            speed,
        )
        audio = np.array(output.audio, dtype=np.float32).ravel()
        duration = np.array(output.pred_dur).astype(np.int64).ravel()
        clear_cache()
        return audio, duration

    kokoro._infer = infer
    kokoro.has_timings = True
    return kokoro


def load_mlx_model(cache):
    """Kokoro on the Apple GPU with MLX, behind kokoro-onnx's text processing."""
    import mlx.core as mx
    from mlx_audio.tts.utils import load_model as load_weights

    model_files(cache)
    weights = cache / "mlx" / MLX_REVISION
    weights.mkdir(parents=True, exist_ok=True)
    for filename in MLX_FILES:
        path = weights / filename
        if not path.exists():
            print(f"Downloading {filename}", flush=True)
            download(
                f"https://huggingface.co/{MLX_WEIGHTS}/resolve/{MLX_REVISION}/{filename}", path
            )
    mx.set_cache_limit(MLX_CACHE_BYTES)
    model = load_weights(weights, model_type="kokoro")

    def run(phonemes, style, speed):
        return model(phonemes, mx.array(style), speed, return_output=True)

    return mlx_kokoro(model.vocab, run, cache, mx.clear_cache)


def backend():
    """How this machine narrates, recorded with every narration."""
    if mlx_available():
        return {
            "backend": "mlx-audio",
            "backend_version": version("mlx-audio"),
            "mlx_version": version("mlx"),
            "mlx_weights": MLX_WEIGHTS,
            "mlx_revision": MLX_REVISION,
            "text_processing": f"kokoro-onnx {version('kokoro-onnx')}",
        }
    return {
        "backend": "kokoro-onnx",
        "backend_version": version("kokoro-onnx"),
        "onnxruntime_version": version("onnxruntime"),
        "provider": "CPUExecutionProvider",
        "cpu_threads": 4,
    }


def section_ranges(blocks):
    """Each section's ``(first, stop)`` block indexes: the title, then one section per
    level 1 or 2 heading."""
    starts = [i for i, block in enumerate(blocks) if i == 0 or block["heading_level"] in (1, 2)]
    return list(zip(starts, starts[1:] + [len(blocks)]))


def speak(kokoro, block, final, at):
    """Synthesize one block at audio sample ``at``: its lead-in, its speech and the pause
    after it (none after the script's ``final`` block). Returns the samples and the cue
    (without its ``section``)."""
    import numpy as np

    speed = 0.9 if block["heading"] else 1.0
    samples, sample_rate, timings = kokoro.create_timed(
        block["text"],
        voice=VOICE,
        speed=speed,
        lang=LANGUAGE,
    )
    words = word_timings(
        block["text"],
        timings,
        lambda word: kokoro.tokenizer.phonemize(word, LANGUAGE),
    )
    if sample_rate != SAMPLE_RATE or not len(samples):
        raise ValueError("Kokoro returned empty audio or an unexpected sample rate")
    if not np.isfinite(samples).all():
        raise ValueError("Kokoro returned invalid audio samples")
    lead_in = 0.8 if block["heading_level"] == 1 else 1.4 if block["heading"] else 0
    lead = np.zeros(round(lead_in * SAMPLE_RATE), dtype=np.float32)
    speech_start_frame = at + len(lead)
    end_frame = speech_start_frame + len(samples)
    pause = (
        0 if final else 1.7 if block["heading_level"] == 1 else 1.1 if block["heading"] else 0.25
    )
    cue = {
        "text": block["text"],
        "heading": block["heading"],
        "heading_level": block["heading_level"],
        "kind": block["kind"],
        "source_line": block["source_line"],
        "source_end_line": block["source_end_line"],
        **({"latex": block["latex"]} if "latex" in block else {}),
        **({"inline_math": block["inline_math"]} if "inline_math" in block else {}),
        **({"cells": block["cells"], "columns": block["columns"]} if "cells" in block else {}),
        "start_frame": at,
        "speech_start_frame": speech_start_frame,
        "end_frame": end_frame,
        "words": [
            {
                "text": word["text"],
                "char": word["char"],
                "start_frame": speech_start_frame + round(word["start"] * SAMPLE_RATE),
                "end_frame": speech_start_frame + round(word["end"] * SAMPLE_RATE),
            }
            for word in words
        ],
        "start_seconds": round(at / SAMPLE_RATE, 3),
        "end_seconds": round(end_frame / SAMPLE_RATE, 3),
    }
    return [lead, samples, np.zeros(int(pause * SAMPLE_RATE), dtype=np.float32)], cue


def serve(source, folder, readings=None):
    """Narrate the sections of ``source`` that another process (the Node ``lonim
    web``) asks for, in its order: one section index per line on stdin.

    Prints ``ready`` once the model is loaded. For each section it writes the samples
    to ``folder/<index>.f32`` (float32, little-endian) and prints ``section {"meta":
    ..., "samples": path}``: the section's cues, with audio samples counted from the
    section's start. A section's audio and cues are those of a whole narration."""
    import numpy as np

    blocks = source_blocks(source, readings)
    ranges = section_ranges(blocks)
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    with job("heavy"):  # Kokoro synthesis: one heavy job at a time on this host
        kokoro = (load_mlx_model if backend()["backend"] == "mlx-audio" else load_model)(
            model_directory()
        )
        print("ready", flush=True)
        for line in sys.stdin:
            index = int(line)
            first, stop = ranges[index]
            heading = blocks[first]["text"]
            cues, parts, at = [], [], 0
            for number in range(first, stop):
                print(
                    f"Narrating {number + 1}/{len(blocks)}: {blocks[number]['text'][:70]}",
                    flush=True,
                )
                pieces, cue = speak(kokoro, blocks[number], number == len(blocks) - 1, at)
                cues.append({**cue, "section": slug(heading)})
                parts += pieces
                at += sum(len(piece) for piece in pieces)
            section = {
                "title": heading.rstrip(".!?"),
                "id": slug(heading),
                "first_cue": 0,
                "start_frame": 0,
                "end_frame": at,
            }
            path = folder / f"{index}.f32"
            np.concatenate(parts).astype("<f4").tofile(path)
            meta = {"sample_rate": SAMPLE_RATE, "cues": cues, "sections": [section]}
            print("section " + json.dumps({"meta": meta, "samples": str(path)}), flush=True)


def narrate(source, destination, readings=None):
    """Narrate ``source`` into the folder ``destination``."""
    # Import inference libraries only when narration runs.
    import imageio_ffmpeg
    import soundfile as sf

    blocks = source_blocks(source, readings)
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    cache = model_directory()
    started = time.monotonic()
    narrator = backend()
    with job("heavy"):  # Kokoro synthesis: one heavy job at a time on this host
        mlx = narrator["backend"] == "mlx-audio"
        kokoro = (load_mlx_model if mlx else load_model)(cache)
        # Publish only a complete rendition; a failure leaves previous outputs available.
        with tempfile.TemporaryDirectory(prefix=".narration-", dir=destination) as temporary:
            draft = Path(temporary)
            cues = []
            sections = []
            with sf.SoundFile(
                draft / "narration.wav",
                "w",
                samplerate=SAMPLE_RATE,
                channels=1,
                subtype="PCM_16",
            ) as audio:
                # The text still to synthesize stands in for the audio still to narrate.
                progress = Progress(sum(len(b["text"]) for b in blocks))
                for index, block in enumerate(blocks, 1):
                    start_frame = audio.tell()
                    if block["heading_level"] in (1, 2) or not sections:
                        if sections:
                            sections[-1]["end_frame"] = start_frame
                        sections.append(
                            {
                                "title": block["text"].rstrip(".!?"),
                                "id": slug(block["text"]),
                                "first_cue": index - 1,
                                "start_frame": start_frame,
                            }
                        )
                    line = f"Narrating {index}/{len(blocks)}: {block['text'][:70]}"
                    print(progress.line(line), flush=True)
                    pieces, cue = speak(kokoro, block, index == len(blocks), start_frame)
                    progress.advance(len(block["text"]))
                    for piece in pieces:
                        audio.write(piece)
                    cues.append({**cue, "section": sections[-1]["id"]})
                duration = audio.tell() / SAMPLE_RATE
                sections[-1]["end_frame"] = audio.tell()
            subprocess.run(
                [
                    imageio_ffmpeg.get_ffmpeg_exe(),
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-nostdin",
                    "-y",
                    "-i",
                    str(draft / "narration.wav"),
                    "-codec:a",
                    "libmp3lame",
                    "-b:a",
                    "128k",
                    str(draft / "narration.mp3"),
                ],
                check=True,
            )
            (draft / "narration.txt").write_text(
                "\n\n".join(block["text"] for block in blocks) + "\n",
                encoding="utf-8",
            )
            metadata = {
                **SETTINGS,
                "source": str(source),
                "heading_speed": 0.9,
                "structure": "Markdown headings retain level, lead-in and chapter pauses",
                **narrator,
                "word_timings": WORD_TIMINGS,
                "duration_seconds": round(duration, 3),
                "elapsed_seconds": round(time.monotonic() - started, 3),
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "invocation": [sys.executable, *sys.argv],
                "cues": cues,
                "sections": sections,
            }
            (draft / "narration.meta.json").write_text(
                json.dumps(metadata, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            for path in draft.iterdir():
                path.replace(destination / path.name)
    print(
        f"Saved {destination / 'narration.mp3'} "
        f"({duration / 60:.1f} minutes; {time.monotonic() - started:.1f}s elapsed)",
        flush=True,
    )


# The modules narration imports, with the distribution that provides each.
REQUIRED = {
    "imageio_ffmpeg": "imageio-ffmpeg",
    "kokoro_onnx": "kokoro-onnx",
    "markdown_it": "markdown-it-py",
    "numpy": "numpy",
    "onnxruntime": "onnxruntime",
    "soundfile": "soundfile",
}


def check_environment():
    """Fail with a clear message when this Python cannot narrate."""
    if sys.version_info < (3, 11):
        sys.exit(f"lonim narrate needs Python 3.11 or later; this is {platform.python_version()}")
    missing = [
        dist for module, dist in REQUIRED.items() if importlib.util.find_spec(module) is None
    ]
    if missing:
        sys.exit(
            "lonim narrate: missing Python packages: "
            + ", ".join(missing)
            + f". Run it with uv: uv run --project {Path(__file__).parent} {Path(__file__)} ..."
        )


def main(argv=None):
    import argparse

    parser = argparse.ArgumentParser(
        prog="narrate.py", description="Narrate an English Markdown script locally with Kokoro"
    )
    parser.add_argument("source", type=Path)
    parser.add_argument("--destination", type=Path, help="the output folder")
    parser.add_argument("--readings", type=Path, help="math readings (JSON)")
    parser.add_argument(
        "--serve",
        type=Path,
        metavar="FOLDER",
        help="narrate the sections asked for on stdin, writing their samples here",
    )
    args = parser.parse_args(argv)
    if not args.serve and not args.destination:
        parser.error("give --destination or --serve")
    check_environment()
    if args.serve:
        serve(args.source, args.serve, args.readings)
    else:
        narrate(args.source, args.destination, args.readings)


if __name__ == "__main__":
    main()
