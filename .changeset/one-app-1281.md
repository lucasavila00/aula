---
"@beff/aula": minor
"@beff/aula-cli": minor
---

The web app of `aula web` and `aula site` is one app (#1281). A move between the videos and their views (the player, the article) changes the URL and does not load the page again, so the engine and the narrator start one time. The URLs do not change: `<video>/` and `<video>/article/`, with `#c<n>` and `#c<n>p<m>` for a section of the article. A link opened cold works on any static host, with no rewrite rule: `aula site` writes the same app page at each path, and the data of each article in `<video>/article.json`. The article now needs JavaScript. It shows before the engine is ready.

On a phone, a tablet or a short landscape window, the chapter list of the article is a part of the page: a wheel or a swipe over it scrolls the page.
