---
"@beff/aula-cloud": patch
---

The Worker checks the JSON of a build (the snapshot, the diff, `aula.json`, the site list and each `aula-bundle.json`) with one parser for each. A refused site or player is a value, not an error. A build releases its slot of the gate, and a refused site aborts its upload, also when an error stops the build.
