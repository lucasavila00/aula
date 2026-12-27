---
"@beff/aula-cli": minor
"@beff/aula-method": patch
---

The code of a video gets no clock and no random numbers.

**Before:** `Date.now()`, `new Date()` and `Math.random()` worked in a video, so two builds of the same code could give different videos. Only the documents said not to use them.

**Now:** each of these calls throws an error at its line, and the error says what to write in its place. The same is true for `Date()` and for an `Intl.DateTimeFormat` that formats no date. A date that you write works as before: `new Date("2026-01-31")`.
