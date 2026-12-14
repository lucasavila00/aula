---
"@beff/aula": patch
---

The CLI now downloads aula-voice's weight files from the `models-avw-…` releases of aula-voice instead of the GitHub Pages host. Pages caches a variant of a weight file with an empty body for minutes at a time (seen 2026-12-14), and the download's retries then all received that same empty body and failed with a wrong SHA-256; the release serves the plain bytes, still gated by the pinned SHA-256. The files are kept in the same asset cache, and the browser player still loads them from the Pages host.
