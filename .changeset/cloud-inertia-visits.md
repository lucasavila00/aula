---
"@beff/aula-cloud": patch
---

Each move between pages of the aula-cloud web app is now an Inertia visit: the playlist cards, the video links and the Developer mode switch do not load the whole page again. The switch now sends `POST /preferences` (`/api/preferences` is gone). After a deploy of a new release, an open tab loads the new web app by itself on its next move: each page carries the version of `@beff/aula-cloud`, and a visit from another version gets `409`.
