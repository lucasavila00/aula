---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

aula says "a 16 bit format" and "a man-o'-war" as they are written.

**Before:** in "a 16 bit format", aula took the word "bit" for the sign of a unit and said "sixteen bits format". It did the same with "mol" in Portuguese and Spanish, and it refused "5 bar". It also refused "man-o'-war", "Will-o'-the-wisp" and "rock-'n'-roll". "25 bps" was always "twenty five bits per second".

**Now:** when the text has the name of a unit, and not a sign, the name stays as it is: "16 bit" is "sixteen bit", and "16 bits" is "sixteen bits". A sign still gets its word: "a 16 GB stick" is "a sixteen gigabyte stick". A word can have a hyphen and an apostrophe side by side. "25 bps" is an error of `aula check` with the two readings, because it is also "twenty five basis points".
