---
"@beff/aula-cli": patch
"@beff/aula": patch
---

The engine makes every path of a site: the page of each view of each video and series, the Markdown file of a video, the name of the site bundle and the URL of each hosted file (`<sha256>/<file>` of its host). `aula site` and `aula web` write them into the site bundle and the page reads them from there, so the page of a video whose id has a space or a `#` and its Markdown link use the same path. `aula web` sends the isolation headers that the engine gives, the same that the service worker of a static site adds.
