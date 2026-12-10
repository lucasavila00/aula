---
"@beff/aula-cli": patch
---

The web page no longer shows the error screen when it loads again by itself: on the first visit to a static host (the isolation service worker) and after a deploy (a stale entry script). The reload stops the work of the page; the errors of that work are not crashes.
