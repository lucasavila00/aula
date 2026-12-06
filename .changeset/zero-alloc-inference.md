---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The duration model and the tagger allocate no heap memory during one inference. The work space is sized once at load. A product with fewer than 4 rows computes only the real rows. The tagger maxout and the tag scores use the shared product. Those weights are packed once at load. Tags stay the same. Frame counts stay the same. Audio stays the same.
