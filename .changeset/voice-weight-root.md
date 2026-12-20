---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The page resolves a relative hosted-file URL of the voice weights against the site root when the page opens, so a move to a video's URL on a site with no `<base>` keeps the file at the site root.
