---
"@beff/aula-method": minor
---

Every number of a layout rule of the method is now an option with a default in its definition. `layout-arrow` takes `{ margin: 0.02, seenOpacity: 0.2 }`, and each other layout rule that reads what is on screen takes `seenOpacity: 0.2` (`layout-brief`, `layout-tiny`, `layout-glyph`, `layout-frame`, `notice-overlap`, `caption-overlap`, `layout-overlap`, `layout-shape` and `layout-contrast`). A theme part changes an option with the `rules` field, for example `{ rules: { "layout-arrow": ["warn", { margin: 0.05 }] } }`.
