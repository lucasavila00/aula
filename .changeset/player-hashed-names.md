---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

The names of more files of a site have a hash of their content: the player lite (`aula-npm/lite-<hash>.html`), the license texts (`aula-npm/third-party-licenses-<hash>.md` and each file in `aula-npm/third-party-licenses/`) and the service worker (`isolation-<hash>.js`). New content has a new name. A browser that has the service worker of an earlier build gets the new one when no page of the site is open.
