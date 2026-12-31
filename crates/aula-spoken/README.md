# aula-spoken

<!-- cargo-rdme start -->

## What it is

A text normaliser for speech, as the one of NVIDIA NeMo is: it writes numbers, amounts, dates, times, units and signs as
the words that a person says, in British English, Brazilian Portuguese and Spanish. `R$ 20` is "vinte reais". It knows only
words of a text: a written word, a sentence, a mark. No digit gets past it, so no model reads a number, and all voices say
the same words for the same text.

It is one crate because the captions and the script of a video need its marks and its short words, but not the model that
finds the sounds of a word.

## What it refuses

- **The sound of a word.** A table of the phonemes of each language looks right here, because the rules are for each
  language too. `aula-voice-g2p` has it: this crate gives text, and no sound.
- **The word list of a product or of an author.** The caller changes a word before and after the step.
- **A form with no known reading.** A rule reads a form only when it has one reading. A form with two readings, or that no
  rule reads, says so in its answer.

Its API has no phoneme, no voice, no time and no file.

## What it exports

| Concept | Why it is here | The same in |
| --- | --- | --- |
| `Language` | Each rule is of one language | |
| `read`, with `Said` and `Sure` | The words of each written word, and how sure the step is of them | The output of `num2words`, for a whole text |
| `say_words` | The same, with the word lists of the caller before and after | |
| `readable` | Only the characters that a person reads | |
| `OPENING`, `FINAL`, `CLAUSE`, `marks`, `is_end_mark`, `without_closing`, `is_factorial` | The one list of the marks of a text, and how they are around a word | The punctuation of a tokenizer |
| `is_short_word` | When a full stop does not end a sentence: `Dr.`, `e.g.`, `No. 5` | The abbreviations of a sentence splitter |
| `inline_form`, `has_inline_form` | A word with its sounds in the text, `[word](/sounds/)`. The step does not change it | The form of the G2P `misaki` |

## What it does not do

| Work | Who does it |
| --- | --- |
| Find the phonemes of a word, and read the IPA of an author | `aula-voice-g2p` |
| Say the words that aula or a project reads in another way | `aula-narration` |
| Cut a text into the sentences of a voice | `aula-script` |
| Split the text of a chapter into words | `aula-timing`. It must find the inline form for this, and it cannot use this crate: each change of a number rule would compile the run of a chapter again. So it has code of its own for that form, and a test of `aula-script` compares the two |

<!-- cargo-rdme end -->
