---
"@beff/aula-cloud": patch
---

Publishing a draft whose merge into main needs a new squash commit works again. The Container packs the squash commit with one git revision per line, so `git pack-objects` reads the list.
