# ADR 86: The author ends a sentence; a text that is not clear is an error, and a sound that is not sure is a warning

aula asks the author about the words, and never about the narrator. Three rules follow from this:

1. **A sentence ends only at the end of a `say`.** The author gives the sentences. aula never looks for the end of a sentence in a text.
2. **A text with no clear words is an error.** This is the same for each narrator.
3. **A sound that is not sure is a warning.** The narrator always speaks.

## The two parts

| Part | Its job | When it has a doubt |
| --- | --- | --- |
| The text step (`aula-text-to-words`) | Writes each number and each sign of one sentence as words. It needs no voice. | **An error.** No narrator has words to speak. |
| The voice, with its G2P (`aula-voice-g2p`) | Finds the sounds of each word, and speaks. It never gets a digit or a sign. | **A warning.** It has sounds for each word, and they can be wrong. |
| `aula-narration` | Gives each part one sentence, puts in the sounds of the author, and makes the error and the warning. | It has no doubt of its own. |

Sounds that the author writes are a third case. Wrong ones are an error: a sound that the language does not have, for example. The author wrote them, so the author corrects them.

## A sentence

```ts
say`Picture a bank as two columns.`,
say`The left column holds what the bank owns,`,
say`mostly loans, with a slice of cash on top.`,
```

These are two sentences. A `say` that ends with `.`, `!`, `?` or `…` ends one. A `say` with another end goes on in the next `say`. A title and a heading are one sentence each.

One of these marks with a space after it, inside a `say`, is an error:

| The author wrote | The author writes |
| --- | --- |
| `A bank owns loans. On the other side,` | Two `say` texts |
| `Dr. Silva vive en Sta. María.` | `Doctor Silva vive en Santa María.` |

## A text that is not clear

`The meeting is on 3/4.` is an error: "3/4" is a date or a fraction. The error gives each reading that aula knows, and [the author picks the words](60-the-author-picks-the-words.md).

The voice of a web page (`@beff/aula-voice`) has an option to be silent for such a part, because nobody can correct the text of a live call; a video has no such option.

## A sound that is not sure

Each of these is a warning, with the sounds that the voice of aula gives the word, as a line to copy:

| The doubt | Example |
| --- | --- |
| A word is a name or another word, at a place where its capital letter does not say which one: the start of a sentence, after a colon, a dash or an opening quotation mark, and in a heading or a title where each word has a capital letter | "Lee llegó tarde." in Spanish |
| The G2P does not know the word | "Vrelkin" |
| The G2P knows the word, and is not sure of its sounds in this sentence | "bondholders" |

No command stops for a warning. The author listens to the word. When it is wrong, the author gives its sounds with `pronounce` or in a lexicon, and each narrator then speaks these sounds.

## Why

**The sentence.** A point also belongs to a short word ("Sta.", "min.", "U.S."). To find the end of a sentence, aula must then have a list of the short words, and each list has holes. A hole is a cut in the middle of a sentence, with the pause of a sentence end, and no check sees it. The author knows where each sentence ends, and already writes the text in parts.

**The error.** The words of a text do not depend on the narrator. A text with two meanings has no words to speak, so each narrator would say a guess. The author is an AI agent that writes the text again at no cost.

**The warning.** The narrator of a video is not fixed: a viewer can select another voice, and a voice of a speech server finds the sounds of a word with its own model. So the doubt of the G2P of aula is not a fact about the video, and `aula check` must not need to know the narrator. The G2P always gives sounds, so there is always something to speak.

## Tradeoffs

- When the author does not read a warning, a narrator can say a word wrong.
- The author cannot write a short word with a point, or a quotation with its own final mark, in the middle of a `say`. `pronounce("Dr.", { ipa })` keeps such a word in the captions.
