---
"@beff/aula-cloud": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

A CDN file now has one URL shape: `<origin>/aula-cdn/<key>`. The origin is aula's host, or the `cloud` of `aula.json`. This is a breaking change: old URLs of aula's host at `/<key>` are not used. The old files stay in R2 and in the manifest, and nothing reads them.
