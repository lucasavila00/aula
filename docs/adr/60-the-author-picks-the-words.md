# ADR 60: The agent that writes the video picks the words

The author of a video is an AI agent. It knows what its text means, and it can write the text again at no cost. A wrong guess of aula is a wrong word that nobody sees.

So aula reads a written form only when all its texts have one meaning. Another form is an error of `aula check` that gives the forms with one meaning. The agent then writes the words, or uses `pronounce` to keep the caption.

| Way | When | Example |
| --- | --- | --- |
| A form of the table | The form has one meaning in each text | `5%`, `$20`, `2020-05-02` |
| **An error** | The form has two meanings, or the table does not have it | `3/4/2013`, `10-3`, `5m` |
| Learned by the model | The sound is knowledge of the word, or comes from the sentence | "kubectl", "read" |
| A note | aula speaks the word, but is not sure of its sound | a new name |

- **The error is the first choice.** A form is not read because one of its meanings is more frequent.
- One table has all the forms, and the README of `crates/aula-text-to-words` prints it. A form that is not in the table is an error, so a text cannot be read in a way that no row describes.
- In Portuguese and Spanish, a number with a feminine form needs a noun whose gender is known. With no such noun, it is an error with the two forms.

## aula controls the subtitles

The subtitles are outside this decision. aula decides where a line breaks, the spacing and the timing. The author writes only `say`, and has no control over the subtitles.

This is a choice between two good things. A break is sometimes not the best one, and the author cannot correct it. We accept that, for these reasons:

- **The rules are simple.** A program can break the lines for each language that aula supports, with a list of its small words.
- **`say` stays a simple API.** The author thinks about what is said, and not about lines.
- **aula can improve the subtitles.** Better breaks, spacing and timing need no change in a video, because no video sets them.
