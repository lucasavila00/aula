---
"@beff/aula": patch
"@beff/aula-cli": patch
---

The site bundle is `bundle-<build id>.json`, named from the entry chunk (#1314): a new `index.js` never reads an old bundle by a fixed name after a deploy. A bundle that does not decode as this build reads it shows "This page changed" with a reload button, not the error screen.
