---
"@beff/aula-cli": patch
---

The Kokoro model files are in `~/.cache/aula/models/` on every system, next to the heavy lock. On macOS, the CLI no longer uses `~/Library/Caches/aula/`, and on Windows and Linux it no longer reads `LOCALAPPDATA` or `XDG_CACHE_HOME`. The first narration after the update downloads the model files again. You can delete the old folder.
