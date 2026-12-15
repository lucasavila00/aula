---
"@beff/aula": patch
"@beff/aula-cli": patch
---

One step of the engine writes numbers, amounts, units, dates and times as words, for each language, before every narrator (issue #1541). aula-voice and the Phonon voices now say the same words for a cue, and no digit gets to a voice: `1.024` is "mil e vinte e quatro" and "mil veinticuatro", `3,5` is "três vírgula cinco" and "tres coma cinco" (aula-voice read both digit by digit in pt-BR and es-419), `R$ 3,50` is "três reais e cinquenta centavos", `1 h` is "uma hora" and "una hora", and `02/12/2026` is "dois de dezembro de dois mil e vinte e seis". English keeps misaki's number words. The Phonon runtime no longer reads numbers, currency or dates itself. Captions show the written text, as before.
