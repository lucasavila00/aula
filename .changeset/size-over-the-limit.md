---
"@beff/aula-cli": patch
---

The error of a file that is too large rounds its size up.

**Before:** a picture some bytes over the limit gave `"huge.png" is 10.0 MB, and the limit is 10.0 MB`.

**Now:** it gives `"huge.png" is 10.1 MB, and the limit is 10.0 MB`. The same is true for a font, a clip and the picture of a sound.
