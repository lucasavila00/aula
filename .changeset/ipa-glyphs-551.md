---
"@beff/aula": patch
"@beff/aula-cli": patch
---

`m.Text` draws the IPA letters of Kokoro and misaki (`ʃ ɹ ɛ ɒ` and the others), the Greek letters and the arrows `↓ → ↗ ↘` with a fallback face, a subset of Noto Sans, where it drew empty boxes. `aula check` warns for a character that no font of aula has, as `no glyph for "日" (a box is drawn)`.
