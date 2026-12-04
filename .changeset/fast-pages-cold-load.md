---
"@beff/aula-cli": patch
---

Speed up `aula site` cold loads by precomputing the sidebar video list in `tree.json`, caching `siteTree` downloads in memory, showing a `Loading videos…` status while listing, and deferring the `aula-voice` narrator worker start until the first project and engine load completes.
