---
"@beff/aula": patch
"@beff/aula-cli": patch
---

Frames match Manim's pixels within a channel delta of 12 (14 on the antialiased edges of curves, where Cairo truncates edge crossings to 1/15 px). The camera uses Manim's frame width, 128/9 units (about 60.05 px a unit at 854×480, not 60). The renderer splits curves into chords as Cairo does (0.1 px), not at vello_cpu's 0.25 px. It merges each stroke outline before it fills it, so the inner side of a join is not drawn too bright. The miter limit is Cairo's 10, not 4. A `Point` is a square of `strokeWidth` pixels of the real frame (4 pixels by default), not of a 1080-pixel-high frame.
