"""Writes the tokenizer data of a spaCy model, for src/tokenizer.rs: data/spacy_en.json of
`en_core_web_sm` 3.8.0, data/spacy_pt.json of `pt_core_news_sm` 3.8.0 and data/spacy_es.json of
`es_core_news_sm` 3.8.0.

    uv run --frozen --project tools python -I tools/export_spacy.py en_core_web_sm data/spacy_en.json
    uv run --frozen --project tools python -I tools/export_spacy.py pt_core_news_sm data/spacy_pt.json
    uv run --frozen --project tools python -I tools/export_spacy.py es_core_news_sm data/spacy_es.json

Run it from crates/aula-voice-g2p. tools/uv.lock has spaCy 3.8 and the models. The file has:

- `prefix`, `suffix`, `infix`, `url`: the patterns of the tokenizer, in Python's syntax (the Rust
  side converts what differs);
- `faster_heuristics`: the tokenizer setting;
- `rules`: the special cases, each a list of `[orth, norm]` (norm is null when the rule sets none);
- `norms`: the `lexeme_norm` table (empty when the model has none), as `[hash, norm]` pairs (spaCy keeps only the 64-bit hash of
  each key: MurmurHash64A of the UTF-8 bytes, seed 1);
- `base_norms`: spaCy's `BASE_NORMS` (quotes, dashes, currency signs), which the vocabulary
  reads after `lexeme_norm` and before the lower case.
"""

import json
import sys

import spacy
from spacy.attrs import NORM, ORTH
from spacy.lang.norm_exceptions import BASE_NORMS

nlp = spacy.load(sys.argv[1], enable=["tok2vec"])
assert nlp.meta["version"] == "3.8.0", nlp.meta["version"]
tokenizer = nlp.tokenizer
assert tokenizer.token_match is None
for name in ("prefix_search", "suffix_search", "infix_finditer", "url_match"):
    assert getattr(tokenizer, name).__self__.flags == 32, name  # re.UNICODE only

rules = {}
for text, tokens in sorted(tokenizer.rules.items()):
    out = []
    for token in tokens:
        assert set(token) <= {ORTH, NORM}, (text, token)
        out.append([token[ORTH], token.get(NORM)])
    rules[text] = out

# es_core_news_sm has no `lexeme_norm` table: its norms are `BASE_NORMS` and the lower case.
table = nlp.vocab.lookups.get_table("lexeme_norm", {})
norms = [[int(key), value] for key, value in table.items()]
# Keys of spaCy's symbols (ids below 1000) would need the symbol table; there are none.
assert all(key >= 1000 for key, _ in norms)

data = {
    "spacy": spacy.__version__,
    "model": nlp.meta["name"] + "-" + nlp.meta["version"],
    "prefix": tokenizer.prefix_search.__self__.pattern,
    "suffix": tokenizer.suffix_search.__self__.pattern,
    "infix": tokenizer.infix_finditer.__self__.pattern,
    "url": tokenizer.url_match.__self__.pattern,
    "faster_heuristics": bool(tokenizer.faster_heuristics),
    "rules": rules,
    "norms": norms,
    "base_norms": BASE_NORMS,
}
with open(sys.argv[2], "w", encoding="utf-8") as out:
    json.dump(data, out, ensure_ascii=False, separators=(",", ":"))
