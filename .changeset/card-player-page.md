---
"@beff/aula-cli": minor
"@beff/aula-cloud": minor
---

The web player has a second page, `lite.html` (the player lite): the player of one video of aula-cloud in a sandboxed `blob:` frame that a page of any origin makes. The page is not cross-origin isolated and registers no service worker. It plays only the cues that the build made (`cloud/voice`), keeps its settings in memory and has no list, article or history. Its host makes each `src` and `href` of the page absolute at the folder of the player, with no `<base>`, and adds `<meta name="aula-site">` with the URL of the video that the tool `watch` gives.

`aula site` copies `lite.html` into each site. aula-cloud keeps it with the other player files, at `/public/player/<player id>/lite.html`.
