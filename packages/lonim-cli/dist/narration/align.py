"""Get word timings from Kokoro's phoneme durations, without a second model.

Kokoro reports when it speaks each phoneme. Spaces in its phoneme stream
separate spoken words. Phonemize each source word alone to count its spoken
words ("2023," gives five, "$250,000" gives four). Walk both sequences in order
to give each source word a start and an end. If context changes the total
count, spread the source words proportionally over the spoken words.
"""

import re

WORD_TIMINGS = "kokoro phoneme durations"


def tokens(text):
    """Return the source words, separated by whitespace, with their character offsets."""
    return [(match.group(), match.start()) for match in re.finditer(r"\S+", text)]


def spoken_words(timings):
    """Return the (start, end) seconds of each group of phonemes between spaces."""
    words, current = [], []
    for timing in timings:
        if timing.phoneme == " ":
            if current:
                words.append((current[0].start, current[-1].end))
            current = []
        else:
            current.append(timing)
    if current:
        words.append((current[0].start, current[-1].end))
    return words


def word_timings(text, timings, phonemize):
    """Return each source word of ``text`` with its spoken start and end in seconds.

    ``phonemize(word)`` must use the same tokenizer and language as the synthesis.
    """
    source = tokens(text)
    spoken = spoken_words(timings)
    if not spoken:
        raise ValueError("Kokoro returned no phoneme timings")
    counts = [len(phonemize(word).split()) for word, _ in source]
    total = sum(counts)
    scale = len(spoken) / total if total else 0
    result, cumulative = [], 0
    for (word, char), count in zip(source, counts):
        first = min(round(cumulative * scale), len(spoken) - 1)
        cumulative += count
        last = max(min(round(cumulative * scale) - 1, len(spoken) - 1), first)
        start = spoken[first][0]
        end = start if count == 0 else spoken[last][1]
        result.append({"text": word, "char": char, "start": round(start, 3), "end": round(end, 3)})
    return result
