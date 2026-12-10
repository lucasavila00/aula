---
"@beff/aula": minor
---

The page of the player shows in a light or a dark mode (#1214). A new Appearance setting picks Auto (the browser's `prefers-color-scheme`), Light or Dark, and the browser keeps it (`aula.mode`). The theme has a new field `mode` (`"viewer"`, the default, or a forced `"light"` or `"dark"`: it wins over the viewer's choice and hides the row), and each colour of `theme.page` is now `{ light, dark }`; `m.mergeTheme` merges each mode on its own. A plain page colour is valid only in a part that forces a mode. The loading splash shows in the same mode. The picture does not change with the mode.
