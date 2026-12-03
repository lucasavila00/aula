---
"@beff/aula": patch
---

The Lottie file writes the points of a path to 0.001 px, not 0.01 px. The player draws a curve as the same chords as Cairo, the renderer of Manim CE. With points rounded to 0.01 px, some curves near Cairo's limit (0.1 px) got more chords than in Cairo: Manim's `Arc` had 18 chords, not 16, and its edge was up to 21 levels from Manim's.
