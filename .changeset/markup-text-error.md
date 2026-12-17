---
"@beff/aula": patch
---

`MarkupText` with a tag that it does not take, or a tag that is not closed, throws an `AulaError` with the text of the problem again (`MarkupText: the tag <u> is not available`), not `[object Object]`.
