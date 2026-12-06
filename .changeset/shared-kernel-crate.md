---
"@beff/aula": patch
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

Move the shared float math into one crate. The voice engine calls that crate. The tagger loads its floats through that crate. Tags stay the same. Frame counts stay the same. Audio stays the same.
