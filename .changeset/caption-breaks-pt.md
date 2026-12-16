---
"@beff/aula-cli": patch
"@beff/aula": patch
---

Brazilian Portuguese and Spanish captions break a block of two lines at the best grammatical boundary, with the rule of the English captions and the tags of the tagger of each language. A line does not end after an article, a preposition or its contraction (`do`, `del`), a conjunction, a relative (`que`, `donde`), a pronoun, a negation or an auxiliary (`é`, `puede`), and does not split a noun from the adjective after it (`triângulo retângulo`, `lado opuesto`), a verb from its infinitive, participle or gerund (`pode crescer`, `fue dibujado`), or a first name from a last name. A line starts before a finite verb, not before an infinitive, a participle or a gerund. The tagger of the language loads at the first captions of a pt-BR or es video: in `aula check`, `aula export` and the player's build worker.
