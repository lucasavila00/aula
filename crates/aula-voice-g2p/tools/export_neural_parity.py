"""Writes tests/data/neural_en.tsv: a text and its phonemes on each line, from the Python model of
aula-voice. Run it with the Python of a checkout of aula-voice (its `src` on the path):

    PYTHONPATH=<aula-voice>/src <aula-voice>/.venv/bin/python tools/export_neural_parity.py \\
        <g2p.safetensors> <aula-voice>/texts/g2p tests/data

The texts are the technical and the hard sentences of aula-voice, and `neural_en_texts.txt`.
"""

import re
import sys
from pathlib import Path

import torch
from aula_voice.g2p.model import Codec, load_model, phonemes
from aula_voice.g2p.sentences import clean

model_file, lists, out = map(Path, sys.argv[1:])
torch.set_num_threads(1)
model = load_model(model_file)
codec = Codec(model.config)
texts = [
    line.split("\t")[0]
    for name in ("technical_en.tsv", "hard_en.tsv")
    for line in (lists / name).read_text(encoding="utf-8").splitlines()
    if line and not line.startswith("#")
]
texts += (out / "neural_en_texts.txt").read_text(encoding="utf-8").splitlines()
rows = []
for text in dict.fromkeys(texts):
    # One sentence at a time, as the voice was trained (`g2p/read.py`).
    sentences = re.split(r"(?<=[.!?…])\s+(?=[^\Wa-z]|[^\w\s])", clean(text))
    rows.append(f"{text}\t{' '.join(filter(None, (phonemes(model, codec, s) for s in sentences)))}\n")
(out / "neural_en.tsv").write_text("".join(rows), encoding="utf-8")
