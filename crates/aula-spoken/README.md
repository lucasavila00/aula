# aula-spoken

<!-- cargo-rdme start -->

The text as a person says it. It is a separate crate because the captions and the script of a video need its marks
and its short words, but not the model that finds the sounds of a word (`aula-voice-g2p`).

The words that a narrator says for the written words of a cue (#1541): one step, for each
language, that writes numbers, amounts, units, dates, times, powers, symbols and file names as
words. Every narrator speaks its output: aula-voice phonemizes it (its neural G2P), and
a speech server gets it as its text. No digit gets past it, so no G2P reads a number, and
two voices say the same words for the same cue. A rule reads a form only when the form has one reading. Of
each written word `read` also says if a rule reads all of it: the others are said with their letters only, and
they get a note of `aula check`.

`spoken` takes the written words of a cue and gives, for each one, the words that are said
for it: letters and sentence marks only. A form of two written words with a sign before its
number (`R$ 20`) gives all its words to the number, and none to the sign. A word in the
inline form (`[word](/phonemes/)`, a `pronounce` word) stays as it is.

The rules of each language are in its module: `en` (a year for four
digits, no "and", "point" and the digits), `pt` and `es` (their own number words, with the
gender of the noun after the number: `1 h` is "uma hora" and "una hora"). `numbers` has the number words of
English.

`ipa` gives the sounds of a word in the standard International Phonetic Alphabet (IPA) as the symbols of the voices of
aula. The stress mark of the standard is before the syllable, and that of these symbols is before the vowel.

<!-- cargo-rdme end -->
