---
"@beff/aula-cli": minor
---

No default parameters outside the Manim CE API (#1469): the exported functions of the CLI that had a default now require that argument explicitly — the `json`/`includeDrafts` of `check` and `checkRoot`, `timeline`'s `json`, `preview`'s `noGuides`, `exportVideo`'s `format`, `videoFormat`'s height and fps, the `view` of `videoHtml`, the `flags`/`values` of `run`, the worker URL of `nodePool`, the `load` of `createNodeBundler` and `serveTasks`, and the `lexicon` of the tokenizers. Pass the former default explicitly (`false`, `720`/`60`, `"video"`, …).
