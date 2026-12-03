---
"@beff/aula-cli": patch
---

`aula web`: the entry chunks of the web app are in a folder of the build, `assets/<id>/` (`index.js`, `build-worker.js`, `aula.js`, `aula-method.js`). `<id>` is a hash of the build's files. The server also serves `/assets/<folder>/<file>`. Now `index.html` is the only file of the app with a fixed name, so a browser never mixes an old file from its cache with the files of a new build. The Pages site gets the same layout, and a page from the browser's cache reloads itself one time after a deploy.
