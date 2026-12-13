---
"@beff/aula": patch
---

Back (and Forward) to a view now gives its scroll back in full. TanStack's restoration applied the saved scroll once, when the route rendered: if the document was then still shorter than its final height — the article's text arrives with the build, fonts and stills settle after — the browser clamped the scroll to the shorter maximum and the rest was lost, so Back from the player could leave the reader short of their place. The router now also keeps each entry's scroll as it leaves it and applies the target again as the document grows, until it is reached; a manual scroll cancels the chase at once, so the reader's place always wins.
