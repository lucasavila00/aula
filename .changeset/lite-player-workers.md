---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The player lite (the card of aula-cloud) starts its workers in Chromium: each worker is a classic `blob:` script that imports the worker of the player with `import()`, because Chromium does not start a module worker from a `blob:` URL of an opaque origin. Its splash script no longer throws on the `blob:` URL of its document.
