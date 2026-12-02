"""Writes data/tagger.bin and data/symbols.txt from spaCy's en_core_web_sm 3.8.0.

tagger.bin is the weights of the `tok2vec` and `tagger` components, little-endian float32, in
this order: the six hash-embedding tables (NORM, PREFIX, SUFFIX, SHAPE, SPACY, IS_SPACE), the
maxout and layer norm of the embedding (W, b, G, b), the same for each of the four encoder
layers, and the tagger's linear layer (W, b). symbols.txt has spaCy's symbol table: line i is the
string whose id is i (the string store gives these strings their symbol id, not their hash).

    uv run --with spacy==3.8.18 --with <en_core_web_sm 3.8.0 wheel> python -I tools/export_tagger.py data
"""

import sys
from pathlib import Path

import numpy as np
import spacy
from spacy.symbols import IDS

out = Path(sys.argv[1])
nlp = spacy.load("en_core_web_sm", enable=["tok2vec", "tagger"])
assert nlp.meta["version"] == "3.8.0", nlp.meta["version"]
t2v = nlp.get_pipe("tok2vec").model
tagger = nlp.get_pipe("tagger")
embeds = sorted([n for n in t2v.walk() if n.name == "hashembed"], key=lambda n: n.attrs["column"])
assert [n.attrs["seed"] for n in embeds] == [8, 9, 10, 11, 12, 13]
maxouts = sorted([n for n in t2v.walk() if n.name == "maxout"], key=lambda n: n.id)
norms = sorted([n for n in t2v.walk() if n.name == "layernorm"], key=lambda n: n.id)
softmax = [n for n in tagger.model.walk() if n.name == "softmax"][0]
arrays = [e.get_param("E") for e in embeds]
for maxout, norm in zip(maxouts, norms):
    arrays += [maxout.get_param("W"), maxout.get_param("b"), norm.get_param("G"), norm.get_param("b")]
arrays += [softmax.get_param("W"), softmax.get_param("b")]
with (out / "tagger.bin").open("wb") as stream:
    for array in arrays:
        stream.write(np.ascontiguousarray(array, dtype="<f4").tobytes())
print("labels", list(tagger.labels))
names = sorted(IDS, key=IDS.get)
assert [IDS[n] for n in names] == list(range(len(names)))
(out / "symbols.txt").write_text("\n".join(names) + "\n", encoding="utf-8")
