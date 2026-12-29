---
"@beff/aula-cli": patch
---

The page Narration of aula-cloud tells a screen reader that its chart loads.

**Before:** while the file of the chart loaded, its place was empty, and nothing said that a part was to come.

**Now:** the place of the chart has `aria-busy` until the chart is there. The page looks the same.
