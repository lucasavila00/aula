---
"@beff/aula-cli": minor
---

**Before:** each part of aula-cloud wrote its own `Cache-Control`. A page had `no-cache` or `no-store`, and some CDNs keep such an answer for a short time.

**Now:** each answer has one of three values. A file that anyone can get is `public, max-age=31536000, immutable`, a file that needs a sign-in is `private, max-age=31536000, immutable`, and each other answer is `private, no-store`. A CDN in front of aula-cloud needs one rule for the whole host name: obey `Cache-Control`. The install guide has the settings that the CDN must have.
