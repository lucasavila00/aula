---
"@beff/aula": minor
"@beff/aula-cli": minor
---

Spanish narration (es-419) (#1418): a root whose `aula.json` has `"language": "es-419"` is tokenized with eSpeak NG `es-419` through a port of misaki's `EspeakG2P`, then Kokoro's token table (`aula tokens --language es-419`). "cielo, zapato, lluvia" gives `sjˈelo, sapˈato, ʝˈuβja`: no /θ/, and /ʝ/ for `ll`. The Spanish lexicon rules read units after a number, symbols alone, file names, powers, amounts in dollars and percents as Spanish words, with decimals written with a comma and thousands with a point; no English rule runs. There is no bare `es` language and no Spain voice. The `aula/aula` weights for es-419, the example root and the method limits are follow-ups.
