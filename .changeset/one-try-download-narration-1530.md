---
"@beff/aula-narration": patch
---

A pinned file downloads in one try, with no retry (#1530): a download that fails, is short or has another SHA-256 is an error that names the file, its URL and the reason, and nothing is kept. `AulaVoiceOptions` no longer has `sleep` and `downloadTried`.
