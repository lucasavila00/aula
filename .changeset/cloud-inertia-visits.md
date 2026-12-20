---
"@beff/aula-cloud": patch
---

Each move between pages of the aula-cloud web app is now an Inertia visit: the top bar links, the playlist cards, the video links and the Developer mode switch do not load the whole page again. The switch now sends `POST /preferences` (`/api/preferences` is gone). After a deploy, an open tab loads the new web app by itself on its next move: each page carries the version of the web app, and a visit from an older version gets `409`.
