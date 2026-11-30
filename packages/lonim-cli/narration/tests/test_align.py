import unittest
from types import SimpleNamespace

from align import spoken_words, word_timings


def timed(phonemes, step=0.1):
    return [
        SimpleNamespace(phoneme=p, start=i * step, end=(i + 1) * step)
        for i, p in enumerate(phonemes)
    ]


class WordTimingTest(unittest.TestCase):
    def test_spoken_words_split_on_spaces(self):
        self.assertEqual(len(spoken_words(timed("ab cd, ef."))), 3)

    def test_source_word_spanning_several_spoken_words(self):
        # "$250,000" is spoken as four words; "per" follows it.
        phonemes = {"covered": "kv", "$250,000": "dl tu fi tz", "per": "pr"}
        result = word_timings(
            "covered $250,000 per", timed("kv dl tu fi tz pr"), lambda w: phonemes[w]
        )
        self.assertEqual([w["text"] for w in result], ["covered", "$250,000", "per"])
        self.assertEqual(result[1]["char"], 8)
        self.assertAlmostEqual(result[1]["start"], 0.3)
        self.assertAlmostEqual(result[1]["end"], 1.4)
        self.assertAlmostEqual(result[2]["start"], 1.5)

    def test_count_mismatch_spreads_proportionally(self):
        result = word_timings("one two", timed("a b c"), lambda w: w)
        self.assertEqual(len(result), 2)
        self.assertLessEqual(result[0]["end"], result[1]["start"])


if __name__ == "__main__":
    unittest.main()
