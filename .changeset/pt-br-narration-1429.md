---
"@beff/aula": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Brazilian Portuguese narration (#1429): a root whose `aula.json` has `"language": "pt-BR"` is checked, previewed, exported and played in Brazilian Portuguese. `aula/aula` speaks it with the aula-voice model of pt-BR (release v0.0.1-pt-br, distilled from Kokoro's `pf_dora`), read by eSpeak NG `pt-br` through misaki's `EspeakG2P` with aula's Portuguese lexicon rules (units after a number, symbols alone, file names, powers, amounts in reais and percents; no English rule runs). Its durations time `check`, `timeline` and `preview` as English does, `export` writes `por` on the subtitle track, and the example root `examples/language-pt-br/` shows it. The method's limits for pt-BR are 165 words a minute and 40 words a paragraph (given in the root's `theme.ts`); the estimate speaks 15.7 characters a second. With no `language`, a root is English, unchanged. The Phonon voices speak English only for now.
