---
"@beff/aula": patch
---

English captions break a block of two lines at the best grammatical boundary, not at the first place where both lines fit (#1636). The engine tags the words with the tagger of the narrator: a line does not end after an article, a preposition, a conjunction, a pronoun or a negation, and does not split a verb group, an adjective from its noun, or a first name from a last name. A break after a comma comes first, then a break before a verb, then a break before a link word, and the two lines are kept close in length. The player, the export and the SRT file get the same lines. Portuguese and Spanish captions keep the break by length for now.
