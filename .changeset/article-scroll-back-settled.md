---
"@beff/aula": patch
---

Back to the article now gives its exact scroll back even when the layout settles after the restore. The chase added for #1443 stopped as soon as the saved scroll was first reached: if the document was still settling then — the article's text arriving with the build — the browser could move the scroll again afterwards (clamping it to a still shorter maximum, or anchoring it to content that moved), and nothing applied the target again, so Back from the player could leave the reader at a fractional position short of their place in Firefox. The router now keeps applying the exact saved scroll whenever the document changes size, until the reader scrolls (a wheel, a touch, a key, a pointer, or a scrollbar drag still cancels the chase at once) or navigates away; a scroll the layout itself moved the browser by is corrected, not taken for the reader's. A reload of the entry being restored no longer overwrites its saved scroll with the still-clamped transient.
