# ADR 60: The agent that writes the video picks the words

The author of a video is an AI agent. It knows what its text means, and it can write the text again at no cost. A wrong guess of aula is a wrong word that nobody sees.

So aula never picks between two readings. In doubt, the agent picks: it writes the words, or uses `pronounce` to keep the caption.

## The rules

They are the same in English, Portuguese and Spanish.

| | Rule | Example |
| --- | --- | --- |
| 1 | **A word is a word.** aula does not change it, whatever is beside it. | "log e", "tan a menudo" |
| 2 | **aula reads numbers.** A number, with its money, unit, date, time or name, is read from its own characters. The words beside it give only an ending, or a doubt. | `$20`, `5 km`, `2020-05-02`, `200 casas` ("duzentas") |
| 3 | **aula does not read mathematics or chemistry.** A formula is an error. The author draws it with `m.MathTex` and says it in words. | `y = 3x + 2`, `x²`, `f(x)`, `H₂O` |
| 4 | **A doubt is an error.** The error gives the forms with one meaning. | `10-20`, `1024 files` |

## How a text is read

| Way | When | Example |
| --- | --- | --- |
| A form of the table | The form has one meaning | `5%`, `$20`, `2020-05-02` |
| **An error** | The form has two meanings, it is a formula, or the table does not have it | `3/4/2013`, `10-3`, `x²` |
| **An error** | The first word of a sentence is a name or another word: its capital letter does not say which one | "Lee llegó tarde." in Spanish, "Nice won the match." |
| Learned by the model | The sound is knowledge of the word, or comes from the sentence | "kubectl", "read" |
| A note | aula speaks the word, but is not sure of its sound | a new name |

- **The error is the first choice.** A form is not read because one of its meanings is more frequent.
- One table has all the forms, and the README of `crates/aula-text-to-words` prints it. A form that is not in the table is an error, so a text cannot be read in a way that no row describes.
- In Portuguese and Spanish, a number with a feminine form takes the gender from the article, then from the noun. A noun for persons is masculine: "duzentos atletas". When neither gives the gender, it is an error with the two forms: `200 caixas` ("o caixa" is the machine, and "a caixa" is the box).
- A word that changes the meaning of a number is a part of its form: `Lei 8.078/1990`, `9:30 a. m.`. It is in the row of the table.

## Captions are under our control

aula decides where a line breaks, the spacing and the timing. The author writes only `say`.
