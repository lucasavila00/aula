"""Writes the parity file of a tagger of tests/tagger_pos_parity.rs: spaCy's tokens and tags of the
sentences of a text file, one on each line, with `pt_core_news_sm` 3.8.0 or `es_core_news_sm` 3.8.0.

    uv run --frozen --project tools python -I tools/export_tagger_parity.py pt_core_news_sm tools/sentences_pt.txt tests/data/tagger_pt.jsonl
    uv run --frozen --project tools python -I tools/export_tagger_parity.py es_core_news_sm tools/sentences_es.txt tests/data/tagger_es.jsonl

Each line is one sentence: `{"text": ..., "tokens": [[text, norm, whitespace, pos], ...]}`.
"""

import json
import sys

import spacy

nlp = spacy.load(sys.argv[1], enable=["tok2vec", "morphologizer"])
assert nlp.meta["version"] == "3.8.0", nlp.meta["version"]
lines = [line for line in open(sys.argv[2], encoding="utf-8").read().splitlines() if line]
with open(sys.argv[3], "w", encoding="utf-8") as out:
    for doc in nlp.pipe(lines):
        tokens = [[t.text, t.norm_, bool(t.whitespace_), t.pos_] for t in doc]
        out.write(json.dumps({"text": doc.text, "tokens": tokens}, ensure_ascii=False) + "\n")
