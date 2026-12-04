---
"@beff/aula": patch
"@beff/aula-method": patch
---

Real-clock `dt` updaters now read per-frame `ValueTracker` (and `ComplexValueTracker`) values during moves instead of only end-of-move values, and Lottie recording now opens and closes dynamic child spans replaced inside real-clock updaters (`become`) during moves. Documented the ambient real-clock stream pattern (pooled dots + animated `ValueTracker`s + fading/draining and removing when finished) in `docs/agents/chapters.md`, `SKILL.md`, and `RULES.md`.
