"""Writes tests/data/neural_<language>.tsv from the Python model of aula-voice: on each line a text, its phonemes, and its
words that can be wrong (`doubt word phonemes`, with `|` between them). Run it with the Python of a checkout of aula-voice:

    <aula-voice>/.venv/bin/python tools/export_neural_parity.py <en, pt or es> <aula-voice> <g2p.safetensors>

The texts are sentences of aula-voice, and `neural_<language>_texts.txt`.
"""

import sys
from pathlib import Path

language, *paths = sys.argv[1:]
repository, model_file = map(Path, paths)
sys.path.insert(0, str(repository / "src"))

import torch  # noqa: E402
from aula_voice.g2p import sentences as english  # noqa: E402
from aula_voice.g2p.model import Codec, load_model, phonemes  # noqa: E402
from aula_voice.g2p.read import cut  # noqa: E402
from aula_voice.g2p.romance import sentences as romance  # noqa: E402

clean, names = {
    "en": (english.clean, ("technical_en.tsv", "hard_en.tsv", "corrections_en.tsv", "letters_en.tsv")),
    "pt": (romance.clean, ("technical_pt-BR.tsv", "hard_pt-BR.tsv", "corrections_pt-BR.tsv", "letters_pt-BR.tsv", "numbers_pt-BR.tsv")),
    "es": (romance.clean, ("technical_es-419.tsv", "hard_es-419.tsv", "corrections_es-419.tsv", "letters_es-419.tsv", "numbers_es-419.tsv")),
}[language]

out = Path(__file__).parent.parent / "tests" / "data"
torch.set_num_threads(1)
model = load_model(model_file)
codec = Codec(model.config)
texts = [
    line.split("\t")[0]
    for name in names
    for line in (repository / "texts" / "g2p" / name).read_text(encoding="utf-8").splitlines()
    if line and not line.startswith("#")
]
texts += (out / f"neural_{language}_texts.txt").read_text(encoding="utf-8").splitlines()
rows = []
for text in dict.fromkeys(texts):
    # One sentence at a time, as the voice was trained (`g2p/read.py`).
    answers = [phonemes(model, codec, sentence) for sentence in cut(clean(text))]
    said = " ".join(answer.ipa for answer in answers if answer.ipa)
    doubts = "|".join(f"{w.doubt} {w.text} {w.ipa}" for answer in answers for w in answer.words if w.doubt)
    rows.append(f"{text}\t{said}\t{doubts}\n")
(out / f"neural_{language}.tsv").write_text("".join(rows), encoding="utf-8")
