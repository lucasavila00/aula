---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

aula cuts a text into sentences, and the voice makes a pause between two sentences.

**Before:** aula guessed if the point of a short word ends the sentence. "The U.S. Army" and "J. Smith" had a pause in the middle, and "at 9 a.m. Then we go." had no pause.

**Now:** the next word decides. A small letter goes on ("the U.S. dollar"), and a word such as "The" or "Then" starts a new sentence. When both are possible, `aula check` gives the error `say-unread` with the words to write: "the US Army", "J Smith".

Titles such as "Gen." and "Sen." are read before a name, and so is "9 a. m." in Spanish.
