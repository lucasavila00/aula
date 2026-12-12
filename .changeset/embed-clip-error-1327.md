---
"@beff/aula": patch
"@beff/aula-cli": patch
---

A missing or unplayable `embed` clip no longer becomes a silent poster frame (#1327): a clip file with no bytes at its path, a media `error` the browser cannot decode past, and a `play()` rejection other than the abort the page's own pause or seek caused each show the page's error once, naming the clip file, and the page asks `play()` no more for that clip instead of retrying it each frame. A `play()` the page's own pause or seek interrupted while it loaded is asked again on the next frame, with no error shown.
