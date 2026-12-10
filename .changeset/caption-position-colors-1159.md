---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The captions of the player sit higher by default: 8 % of the picture height above its bottom edge, not at the edge (#1159). They still move above the bar while the controls show. Two new rows of the settings menu, after Captions: Caption position (Bottom or Top) and Caption colours (White on dark or Yellow on dark). Each row shows "Auto · <value>" for the video's value, and has "Use the video's value"; the browser keeps a pick (`aula.captions.position`, `aula.captions.colors`). The theme has two new fields for their defaults: `captions.position` (`"bottom"`, the default, or `"top"`) and `captions.colors` (`"white-on-dark"`, the default, or `"yellow-on-dark"`). The exported MP4 does not change.
