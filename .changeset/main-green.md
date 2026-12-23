---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The comments of the types of `@beff/aula` have no issue numbers and no names of private packages.

aula-cloud: `/register` and `/token` read a request that is too large to its end, up to 8 MB, and then refuse it. The client always gets the answer 413, not a closed connection.

The title of the warnings of a build, on its page in aula-cloud, is a heading for a screen reader.
