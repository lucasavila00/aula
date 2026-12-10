---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The scene keeps a position and a stroke width to 0.001 px, as the outlines, not to 0.01 px. A pruned key was within 0.01 px of the rounded numbers, so with the rounding a point could be 0.015 px from its place: an object whose speed changes (a stream whose `rate` tracker a move animates) drew frames that differ from the recording that keeps every look (#1148).
