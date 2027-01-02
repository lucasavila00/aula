---
"@beff/aula-cli": patch
---

An aula-cloud install lets each cache keep each file at `/aula-cdn/<key>`, as aula's CDN does.

**Before:** a file whose name has no hash got `Cache-Control: private, no-store`, so a browser downloaded it each time. These are the voices, the music and the license texts of older versions of aula.

**Now:** each file of the CDN gets `Cache-Control: public, max-age=31536000, immutable`.
