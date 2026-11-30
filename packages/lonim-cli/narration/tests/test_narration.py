import json
import tempfile
import unittest
from contextlib import chdir
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np
import soundfile as sf

from narrate import SAMPLE_RATE, mlx_kokoro, narrate, spoken_blocks


class NarrationTests(unittest.TestCase):
    def test_markdown_keeps_prose_including_link_labels_and_list_items(self):
        blocks = spoken_blocks(
            "# Title\n\nAn **important** [claim](other.md)\ncontinued here.\n\n"
            "- First point.\n- Second with `AI`.\n\n```python\nprivate_code()\n```\n"
        )
        self.assertEqual(
            [block["text"] for block in blocks],
            ["Title.", "An important claim continued here.", "First point.", "Second with AI."],
        )
        self.assertEqual(blocks[0]["heading_level"], 1)
        self.assertEqual(blocks[2]["kind"], "list_item")
        self.assertEqual(blocks[2]["source_line"], 6)
        sections = spoken_blocks("# Title\n\n## Chapter\n\nWords.")
        self.assertEqual([block["heading_level"] for block in sections], [1, 2, 0])

    def test_empty_document_fails_before_loading_models(self):
        with self.assertRaisesRegex(ValueError, "no speakable text"):
            spoken_blocks("<!-- empty -->")

    def test_table_rows_keep_relationships_without_speaking_markdown_delimiters(self):
        blocks = spoken_blocks(
            "# Money\n\n| Arrangement | Holder rights |\n|---|---|\n"
            "| Bitcoin | No conventional reserves. |\n| Deposit | A bank liability. |\n"
        )
        self.assertEqual(blocks[1]["kind"], "table_header")
        self.assertEqual(blocks[2]["text"], "Bitcoin: No conventional reserves.")
        self.assertEqual(blocks[2]["columns"], ["Arrangement", "Holder rights"])
        self.assertEqual(blocks[2]["source_line"], 5)
        self.assertNotIn("|", " ".join(block["text"] for block in blocks))

    def test_math_is_spoken_explicitly_and_original_notation_is_retained(self):
        markdown = "# Formula\n\nLet $`P_t`$ mean price.\n\n```math\nR=P_1/P_0-1\n```\n"
        with self.assertRaisesRegex(ValueError, "explicit spoken reading"):
            spoken_blocks(markdown)
        blocks = spoken_blocks(
            markdown,
            {
                "P_t": "P at time t",
                "R=P_1/P_0-1": "Return equals final price divided by initial price, minus one.",
            },
        )
        self.assertEqual(blocks[1]["text"], "Let P at time t mean price.")
        self.assertEqual(blocks[1]["inline_math"][0]["latex"], "P_t")
        self.assertEqual(blocks[2]["kind"], "equation")
        self.assertEqual(blocks[2]["latex"], "R=P_1/P_0-1")
        self.assertIn("Return equals final price", blocks[2]["text"])

    def test_audio_timings_cover_every_block_and_failed_rerun_preserves_outputs(self):
        # Exercise real WAV writing and MP3 encoding without downloading/loading a model.
        with tempfile.TemporaryDirectory() as temporary, chdir(temporary):
            home = Path(temporary)
            cache = home / ".cache/lonim/models/kokoro-v1.0"
            cache.mkdir(parents=True)
            for name in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
                (cache / name).touch()
            source = Path("article.md")
            source.write_text("# Title\n\nFirst paragraph.\n\nLast paragraph.")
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
                output = Path("out/article")
                narrate(source, output)
                metadata = json.loads((output / "narration.meta.json").read_text())
                self.assertEqual(metadata["cues"][0]["heading_level"], 1)
                self.assertEqual(metadata["cues"][0]["speech_start_frame"], 19200)
                self.assertEqual(metadata["cues"][1]["kind"], "paragraph")
                words = metadata["cues"][1]["words"]
                self.assertEqual([w["text"] for w in words], ["First", "paragraph."])
                speech = metadata["cues"][1]["speech_start_frame"]
                self.assertEqual(words[1]["start_frame"], speech + round(0.03 * SAMPLE_RATE))
                self.assertEqual(metadata["voice"], "bf_emma")
                self.assertEqual(metadata["language"], "en-gb")
                self.assertEqual([cue["start_seconds"] for cue in metadata["cues"]], [0, 2.6, 2.95])
                self.assertEqual(metadata["duration_seconds"], 3.05)
                self.assertAlmostEqual(sf.info(output / "narration.wav").duration, 3.05)
                self.assertGreater((output / "narration.mp3").stat().st_size, 1000)
                self.assertEqual(
                    (output / "narration.txt").read_text(),
                    "Title.\n\nFirst paragraph.\n\nLast paragraph.\n",
                )
                self.assertEqual(metadata["sections"][0]["end_frame"], 73200)
                self.assertEqual(metadata["cues"][1]["start_frame"], 62400)
                previous = {
                    path.name: path.read_bytes() for path in output.iterdir() if path.is_file()
                }
                source.write_text("# Title\n\nChanged paragraph.\n\nLast paragraph.")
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
            source = Path("article.md")
            source.write_text("# Title\n\nFirst paragraph.")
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
                    narrate(source, Path("narrations/article"))
                with patch("narrate.mlx_available", return_value=True):
                    narrate(source, Path("narrations/article"))
            self.assertEqual(models["cpu"].create_timed.call_count, 2)
            self.assertEqual(models["mlx"].create_timed.call_count, 2)
            metadata = json.loads(Path("narrations/article/narration.meta.json").read_text())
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
