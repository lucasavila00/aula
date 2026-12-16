"""Writes tests/data/tagger_pt.jsonl: spaCy's tokens and tags of the sentences of
tools/sentences_pt.txt, with `pt_core_news_sm` 3.8.0, for tests/tagger_pt_parity.rs.

    uv run --frozen --project tools python -I tools/export_tagger_pt_parity.py tools/sentences_pt.txt tests/data/tagger_pt.jsonl

Each line is one sentence: `{"text": ..., "tokens": [[text, norm, whitespace, pos], ...]}`.
"""

import json
import sys

import spacy

nlp = spacy.load("pt_core_news_sm", enable=["tok2vec", "morphologizer"])
assert nlp.meta["version"] == "3.8.0", nlp.meta["version"]
lines = [line for line in open(sys.argv[1], encoding="utf-8").read().splitlines() if line]
with open(sys.argv[2], "w", encoding="utf-8") as out:
    for doc in nlp.pipe(lines):
        tokens = [[t.text, t.norm_, bool(t.whitespace_), t.pos_] for t in doc]
        out.write(json.dumps({"text": doc.text, "tokens": tokens}, ensure_ascii=False) + "\n")
