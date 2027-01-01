---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

**Before:** in Portuguese and Spanish, a number before a noun with two genders got one of them, and the noun won over the article: "os 200 caixas eletrônicos" was spoken "os duzentas caixas eletrônicos".

**Now:** the article decides: "os duzentos caixas eletrônicos". With no article, a number before such a noun ("200 caixas", "200 atletas", "200 guardias") is the error `say-unread`, with the two forms to write. Other nouns with one known gender are read as before.

- A number such as `200/1967` is the number of a law only directly after the name of the law: `Lei 8.078/1990`, `Ley Orgánica 3/2018`. With other words between them, it is an error.
- In Spanish, `1.º` before a word that aula does not know is an error: write "primer" or "primero".
