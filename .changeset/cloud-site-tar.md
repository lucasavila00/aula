---
"@beff/aula-cloud": patch
---

aula-cloud stores each site as one tar object in R2 (`sites/<id>.tar`) with its file index in `sites/<id>.json`, instead of one object for each file. An upload or build stores the site with one multipart upload, and a file of a site is a ranged read of its tar. The first fetch of a player from npm is its own step, `player`, of a build. The R2 layout changes: until v1 an install is disposable, so deploy a fresh install instead of upgrading an old one.
