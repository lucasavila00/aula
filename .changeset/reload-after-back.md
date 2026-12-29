---
"@beff/aula-cli": patch
---

aula-cloud keeps the place of a video page when a person goes Back to it and reloads at once.

**Before:** a scroll at the moment of Back put its place in the history of the video page. For 0.1 s after the video page came, a reload opened that page at the wrong place, for example at its top.

**Now:** the history has the right place as soon as the video page is there.
