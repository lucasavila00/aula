---
"@beff/aula-cli": patch
"@beff/aula-method": patch
---

An open page of a site of `aula build` takes a new version of the site by itself. When a person opens another page, or a file is missing, the player compares its version with the server, and the browser loads the page in full if they are different. The video, the view and the time stay. A file that is missing in the same version shows its URL on the error screen. A link with `?t=<seconds>` also starts at its time when the video is not built yet.
