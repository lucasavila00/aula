---
"@beff/aula-cli": patch
"@beff/aula": patch
---

Brazilian Portuguese captions break a block of two lines at the best grammatical boundary, with the rule of the English captions and the tags of the pt-BR tagger. A line does not end after an article, a preposition or its contraction (`do`, `na`), a conjunction, a relative (`que`, `onde`), a pronoun, a negation or an auxiliary (`é`, `pode`), and does not split two verbs or a first name from a last name. The tagger loads at the first pt-BR captions: in `aula check`, `aula export` and the player's build worker. Spanish captions keep the break by length for now.
