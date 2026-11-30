"""Narration on the CPU reference path is reproducible on one machine.

Narrates one sentence twice with Kokoro on ONNX Runtime's CPU provider and asserts
identical samples and word timings. Outside CI it skips when the Kokoro model files are
missing; in CI they download on first use, and the workflow caches them.
"""

import os
import unittest

from heavy import job
from narrate import LANGUAGE, VOICE, load_model, model_directory

MODEL_FILES = ("kokoro-v1.0.onnx", "voices-v1.0.bin")
SENTENCE = "A bank lends the deposits of savers to borrowers, plus interest."


def narrate(cache):
    import onnxruntime as ort

    from align import word_timings

    ort.set_seed(0)  # Kokoro's vocoder draws random noise; seed it before the session
    kokoro = load_model(cache)
    samples, _, timings = kokoro.create_timed(SENTENCE, voice=VOICE, speed=1.0, lang=LANGUAGE)
    words = word_timings(SENTENCE, timings, lambda w: kokoro.tokenizer.phonemize(w, LANGUAGE))
    return samples, words


class ReproducibilityTest(unittest.TestCase):
    def test_cpu_narration_is_deterministic(self):
        cache = model_directory()
        missing = [name for name in MODEL_FILES if not (cache / name).exists()]
        if missing and not os.environ.get("CI"):
            self.skipTest(f"Kokoro model files missing from {cache}: {missing}")
        import numpy as np

        with job("heavy"):  # Kokoro synthesis: one heavy job at a time on this host
            first_samples, first_words = narrate(cache)
            second_samples, second_words = narrate(cache)
        self.assertGreater(len(first_samples), 0)
        self.assertTrue(np.array_equal(first_samples, second_samples))
        self.assertEqual(first_words, second_words)


if __name__ == "__main__":
    unittest.main()
