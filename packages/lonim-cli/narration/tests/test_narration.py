import json
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np
import soundfile as sf

from narrate import SAMPLE_RATE, mlx_kokoro, narrate, read_script


def write_script(path, *paragraphs):
    """A narration script: the title, then one paragraph per text."""
    cues = [{"text": "Title.", "kind": "title", "place": None}]
    cues += [{"text": text, "kind": "paragraph", "place": "a.ts:3"} for text in paragraphs]
    path.write_text(json.dumps({"cues": cues}))


class NarrationTests(unittest.TestCase):
    def test_a_script_needs_cues_with_a_kind(self):
        with tempfile.TemporaryDirectory() as temporary:
            source = Path(temporary) / "script.json"
            source.write_text(json.dumps({"cues": []}))
            with self.assertRaisesRegex(ValueError, "no cues"):
                read_script(source)
            source.write_text(json.dumps({"cues": [{"text": "T.", "kind": "list"}]}))
            with self.assertRaisesRegex(ValueError, "kind"):
                read_script(source)

    def test_audio_timings_cover_every_block_and_failed_rerun_preserves_outputs(self):
        # Exercise real WAV writing without downloading or loading a model.
        with tempfile.TemporaryDirectory() as temporary, chdir(temporary):
            home = Path(temporary)
            cache = home / ".cache/lonim/models/kokoro-v1.0"
            cache.mkdir(parents=True)
            for name in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
                (cache / name).touch()
            source = Path("script.json")
            write_script(source, "First paragraph.", "Last paragraph.")
            # A tenth of a second per block, with a non-silent test signal.
            samples = np.sin(np.arange(2400) / 10).astype(np.float32) * 0.1
            model = Mock()

            def create_timed(text, **settings):
                # One phoneme per character, 5 ms each, spaces separating words.
                timings = [
                    SimpleNamespace(phoneme=c, start=i * 0.005, end=(i + 1) * 0.005)
                    for i, c in enumerate(text)
                ]
                return samples, SAMPLE_RATE, timings

            model.create_timed.side_effect = create_timed
            model.tokenizer.phonemize.side_effect = lambda word, lang: word
            with (
                patch("narrate.mlx_available", return_value=False),
                patch("onnxruntime.InferenceSession"),
                patch("kokoro_onnx.Kokoro.from_session", return_value=model),
            ):
                output = Path("out/video")
                narrate(source, output)
                metadata = json.loads((output / "narration.meta.json").read_text())
                self.assertEqual(metadata["cues"][0]["kind"], "title")
                self.assertEqual(metadata["cues"][0]["speech_start_frame"], 19200)
                self.assertEqual(metadata["cues"][1]["kind"], "paragraph")
                words = metadata["cues"][1]["words"]
                self.assertEqual([w["text"] for w in words], ["First", "paragraph."])
                speech = metadata["cues"][1]["speech_start_frame"]
                self.assertEqual(words[1]["start_frame"], speech + round(0.03 * SAMPLE_RATE))
                self.assertEqual(metadata["voice"], "bf_emma")
                self.assertEqual(metadata["language"], "en-gb")
                starts = [cue["start_frame"] / SAMPLE_RATE for cue in metadata["cues"]]
                self.assertEqual(starts, [0, 2.6, 2.95])
                self.assertEqual(metadata["duration_seconds"], 3.05)
                self.assertAlmostEqual(sf.info(output / "narration.wav").duration, 3.05)
                self.assertEqual(
                    sorted(p.name for p in output.iterdir()),
                    ["narration.meta.json", "narration.wav"],
                )
                self.assertEqual(metadata["chapters"][0]["end_frame"], 73200)
                self.assertEqual(metadata["cues"][1]["start_frame"], 62400)
                previous = {
                    path.name: path.read_bytes() for path in output.iterdir() if path.is_file()
                }
                write_script(source, "Changed paragraph.", "Last paragraph.")
                model.create_timed.side_effect = RuntimeError("Inference interrupted")
                with self.assertRaisesRegex(RuntimeError, "Inference interrupted"):
                    narrate(source, output)
                self.assertEqual(
                    {p.name: p.read_bytes() for p in output.iterdir() if p.is_file()}, previous
                )
                self.assertTrue(source.exists())

    def test_mlx_backend_narrates_with_timings(self):
        with tempfile.TemporaryDirectory() as temporary, chdir(temporary):
            Path(".cache/lonim/models/kokoro-v1.0").mkdir(parents=True)
            source = Path("script.json")
            write_script(source, "First paragraph.")
            samples = np.sin(np.arange(2400) / 10).astype(np.float32) * 0.1

            def create_timed(text, **settings):
                timings = [
                    SimpleNamespace(phoneme=c, start=i * 0.005, end=(i + 1) * 0.005)
                    for i, c in enumerate(text)
                ]
                return samples, SAMPLE_RATE, timings

            models = {}
            for name in ("cpu", "mlx"):
                models[name] = Mock()
                models[name].create_timed.side_effect = create_timed
                models[name].tokenizer.phonemize.side_effect = lambda word, lang: word
            with (
                patch("narrate.load_model", return_value=models["cpu"]),
                patch("narrate.load_mlx_model", return_value=models["mlx"]),
                patch("narrate.version", return_value="0"),
            ):
                with patch("narrate.mlx_available", return_value=False):
                    narrate(source, Path("narrations/video"))
                with patch("narrate.mlx_available", return_value=True):
                    narrate(source, Path("narrations/video"))
            self.assertEqual(models["cpu"].create_timed.call_count, 2)
            self.assertEqual(models["mlx"].create_timed.call_count, 2)
            metadata = json.loads(Path("narrations/video/narration.meta.json").read_text())
            self.assertEqual(metadata["backend"], "mlx-audio")
            self.assertEqual(metadata["voice"], "bf_emma")
            self.assertEqual(
                [w["text"] for w in metadata["cues"][1]["words"]], ["First", "paragraph."]
            )

    def test_mlx_inference_keeps_kokoro_onnx_phonemes_and_timings(self):
        # A stand-in for the MLX model: 3 frames (600 samples each) per token.
        from kokoro_onnx.config import DEFAULT_VOCAB as vocab

        calls, cleared = [], []

        def run(phonemes, style, speed):
            calls.append((phonemes, style.shape, speed))
            frames = np.full(len(phonemes) + 2, 3)
            audio = np.sin(np.arange(frames.sum() * 600) / 10).astype(np.float32) * 0.1
            return SimpleNamespace(audio=audio[None, :], pred_dur=frames)

        with tempfile.TemporaryDirectory() as temporary:
            cache = Path(temporary)
            with (cache / "voices-v1.0.bin").open("wb") as voices:
                np.savez(voices, bf_emma=np.ones((510, 1, 256), np.float32))
            (cache / "kokoro-v1.0.onnx").touch()
            kokoro = mlx_kokoro(vocab, run, cache, lambda: cleared.append(True))
            samples, rate, timings = kokoro.create_timed(
                "Banks lend money.", voice="bf_emma", speed=1.0, lang="en-gb"
            )
        phonemes = kokoro.tokenizer.phonemize("Banks lend money.", "en-gb")
        self.assertEqual(calls[0][0], phonemes)
        self.assertEqual(calls[0][1], (1, 256))
        self.assertEqual(rate, SAMPLE_RATE)
        self.assertGreater(len(samples), 0)
        self.assertEqual("".join(t.phoneme for t in timings), phonemes)
        self.assertEqual(len(cleared), len(calls))
