---
"@beff/aula-cli": patch
"@beff/aula-cloud": patch
---

The player lite reads the page of the video as the content of a `<template>`, so the `<base href>` of that page no longer breaks the `base-uri 'self'` CSP of the card in Claude.
