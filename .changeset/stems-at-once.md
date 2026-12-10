---
"@beff/aula-cli": patch
---

The player loads the stems of a video's music all at the same time, not one after the other. A video starts after all its stems are loaded, so a click on a video now waits for the slowest stem, not for the sum of the stems.
