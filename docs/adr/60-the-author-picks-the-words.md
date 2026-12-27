# ADR 60: The agent that writes the video picks the words

The author of a video is an AI agent. It knows what its text means, and it can write the text again at no cost. A wrong guess of aula is a wrong word that nobody sees.

So when aula is not sure how to say a written form, `aula check` gives a note with the form and what the voice will say. The agent then writes the words, or uses `pronounce` to keep the caption.

| Way | When | Example |
| --- | --- | --- |
| A rule | The form always has one reading, and is so common that a note is only noise | `5%`, `$20` |
| Learned by the model | The sound is knowledge of the word, or comes from the sentence | "kubectl", "read" |
| **A note** | All the rest: two readings are possible, or the form is rare | `3/4/2013`, `10 - 3` |

- **The note is the first choice.** A new rule needs a note that authors get often and always answer in the same way.
- A rule can take the usual one of two readings only when `aula check` also gives the note, for example for `3:00`.
- One general test makes the note: no rule reads all of a word that has a digit or a sign. There is no list of the forms.
