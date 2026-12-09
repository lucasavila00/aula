---
"@beff/aula-cli": patch
---

Web app: it supports one list of browsers (Chrome and Edge 132, Firefox 134, Safari 18.2, and later). The build lowers the syntax to it and adds the polyfills that it needs, in the page and in its workers. The app no longer stops on Safari 27.2 with `Object is not disposable` (#1047).
