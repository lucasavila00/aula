---
"@beff/aula-cli": patch
---

A download of a pinned file that fails in transport, with HTTP 5xx, short or with another SHA-256 is tried again up to four times, after a wait that doubles each time, and each failed try is logged with its reason. A failure that remains names the URL and why it failed, for a transport failure the code of its cause (#1428).
