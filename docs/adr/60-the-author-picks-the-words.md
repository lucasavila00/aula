# ADR 60: The agent that writes the video picks the words

The author of a video is an AI agent. It knows what its text means, and it can write the text again at no cost. A wrong guess of aula is a wrong word that nobody sees.

So aula reads a written form only when all its texts have one meaning. Another form is an error of `aula check` that gives the forms with one meaning. The agent then writes the words, or uses `pronounce` to keep the caption.

| Way | When | Example |
| --- | --- | --- |
| A form of the table | The form has one meaning in each text | `5%`, `$20`, `2020-05-02` |
| **An error** | The form has two meanings, or the table does not have it | `3/4/2013`, `10-3`, `5m` |
| **An error** | The first word of a sentence is a name or another word: its capital letter does not say which one | "Lee llegó tarde." in Spanish, "Nice won the match." |
| Learned by the model | The sound is knowledge of the word, or comes from the sentence | "kubectl", "read" |
| A note | aula speaks the word, but is not sure of its sound | a new name |

- **The error is the first choice.** A form is not read because one of its meanings is more frequent.
- One table has all the forms, and the README of `crates/aula-text-to-words` prints it. A form that is not in the table is an error, so a text cannot be read in a way that no row describes.
- In Portuguese and Spanish, a number with a feminine form needs a noun whose gender is known. With no such noun, it is an error with the two forms.

## Captions are under our control

aula decides where a line breaks, the spacing and the timing. The author writes only `say`.
