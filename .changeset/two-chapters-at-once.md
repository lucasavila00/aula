---
"@beff/aula-cli": patch
---

The page of a video: it does not stop with the error `An ArrayBuffer is detached and could not be cloned` when two chapters finish their load at the same time, for example because they wait for the same picture.
