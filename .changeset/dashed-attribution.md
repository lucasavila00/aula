---
"@beff/aula-method": patch
---

A dashed shape's tag can say `plan` or `planned`, or name an owner whose possessive is a later word, such as "PBS team's plan" or "IMF staff's" (issue #524). The kind of view is a whole word, so `planet` is not a plan, and `the team's` names no owner. Before, the check had no word for a plan, and a possessive counted only when the capitalised word itself had `'s`, such as "Smith's".
