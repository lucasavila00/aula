"""Writes the tagger data of a spaCy model: its weights, its labels and spaCy's symbol table.

    uv run --frozen --project tools python -I tools/export_tagger.py en_core_web_sm data
    uv run --frozen --project tools python -I tools/export_tagger.py pt_core_news_sm data
    uv run --frozen --project tools python -I tools/export_tagger.py es_core_news_sm data

Run it from crates/aula-voice-g2p. The models (tools/uv.lock) and their files:

- `en_core_web_sm` 3.8.0, components `tok2vec` and `tagger`: tagger.bin and labels_en.txt;
- `pt_core_news_sm` 3.8.0, components `tok2vec` and `morphologizer`: tagger_pt.bin and
  labels_pt.txt;
- `es_core_news_sm` 3.8.0, components `tok2vec` and `morphologizer`: tagger_es.bin and
  labels_es.txt.

The weights file is little-endian float32, in this order: the six hash-embedding tables (NORM,
PREFIX, SUFFIX, SHAPE, SPACY, IS_SPACE), the maxout and layer norm of the embedding (W, b, G, b),
the same for each of the four encoder layers, and the linear layer of the labels (W, b). The
labels file has the label of each output of the linear layer, one on each line. A morphologizer
label is a list of features (`Gender=Masc|Number=Sing|POS=NOUN`). symbols.txt has spaCy's symbol
table: line i is the string whose id is i (the string store gives these strings their symbol id,
not their hash). It is the same for each model.

`packages/aula-voice/src/tagger-files.ts` pins the files of the pt-BR and es taggers. Upload each
to `aula-models/spacy/<model>-3.8.0/<sha256>/<file>` with
`Cache-Control: public, max-age=31536000, immutable`.
"""

import sys
from pathlib import Path

import numpy as np
import spacy
from spacy.symbols import IDS

MODELS = {
    "en_core_web_sm": ("tagger", "tagger.bin", "labels_en.txt"),
    "pt_core_news_sm": ("morphologizer", "tagger_pt.bin", "labels_pt.txt"),
    "es_core_news_sm": ("morphologizer", "tagger_es.bin", "labels_es.txt"),
}

name, out = sys.argv[1], Path(sys.argv[2])
component, weights_file, labels_file = MODELS[name]
nlp = spacy.load(name, enable=["tok2vec", component])
assert nlp.meta["version"] == "3.8.0", nlp.meta["version"]
t2v = nlp.get_pipe("tok2vec").model
tagger = nlp.get_pipe(component)
assert tagger.cfg.get("normalize", False) is False
embeds = sorted([n for n in t2v.walk() if n.name == "hashembed"], key=lambda n: n.attrs["column"])
assert [n.attrs["seed"] for n in embeds] == [8, 9, 10, 11, 12, 13]
assert [n.get_param("E").shape[0] for n in embeds] == [5000, 1000, 2500, 2500, 50, 50]
maxouts = sorted([n for n in t2v.walk() if n.name == "maxout"], key=lambda n: n.id)
norms = sorted([n for n in t2v.walk() if n.name == "layernorm"], key=lambda n: n.id)
softmax = [n for n in tagger.model.walk() if n.name == "softmax"][0]
labels = list(tagger.labels)
assert softmax.get_param("W").shape == (len(labels), 96)
assert all("\n" not in label and label != "" for label in labels)
arrays = [e.get_param("E") for e in embeds]
for maxout, norm in zip(maxouts, norms):
    arrays += [maxout.get_param("W"), maxout.get_param("b"), norm.get_param("G"), norm.get_param("b")]
arrays += [softmax.get_param("W"), softmax.get_param("b")]
with (out / weights_file).open("wb") as stream:
    for array in arrays:
        stream.write(np.ascontiguousarray(array, dtype="<f4").tobytes())
(out / labels_file).write_text("\n".join(labels) + "\n", encoding="utf-8")
names = sorted(IDS, key=IDS.get)
assert [IDS[n] for n in names] == list(range(len(names)))
(out / "symbols.txt").write_text("\n".join(names) + "\n", encoding="utf-8")
