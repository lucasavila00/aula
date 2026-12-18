---
"@beff/aula": patch
---

`m.RandomColorGenerator(seed)` and `m.randomColor()` pick from the palette names in sorted order everywhere. Before, a test runner that kept the order of the source file picked other colours than Node and the browser for the same seed.
