---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

In Portuguese and Spanish, 200 is "duzentos" or "duzentas": aula now takes the gender from the article, then from the noun, and gives an error when neither says it.

**Before:** the noun won over the article: "os 200 caixas eletrônicos" was spoken "os duzentas caixas eletrônicos". Some usual nouns had a wrong gender ("duzentas pediatras"), and others were an error ("200 computadores", "200 policías").

**Now:** it is spoken "os duzentos caixas eletrônicos". A noun for persons is masculine: "duzentos pediatras", "doscientos policías". With no article, a noun with two genders and two meanings ("200 caixas", "200 guardias") is the error `say-unread`, with the two forms to write.

- A number such as `200/1967` is the number of a law only directly after the name of the law: `Lei 8.078/1990`, `Ley Orgánica 3/2018`. With other words between them, it is an error.
- In Spanish, `1.º` before a word that aula does not know is an error: write "primer" or "primero".
