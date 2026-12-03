---
"@beff/aula-method": patch
---

`sources` has one rule: `aula check` warns for each source that is a file path and is not a file. It no longer warns when a paragraph has no sources, `["recap"]` is no longer a special value, and the check that the last paragraph is a recap is removed (the sentence in Scripts 9 stays, with no check). The check read the tag of the paragraph and not what it says, and it passed a recap that adds facts.
