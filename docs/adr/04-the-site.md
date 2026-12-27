# ADR 04: A site is static files, and only a correct video gets one

`aula build` writes a site: the pages, the player and the files of each video.

- **Any static file server serves a site**, with no special header. There is no server of aula.
- **Each route has an HTML page**, so a direct link works.
- **The browser draws the pages from saved scenes.** The build saves the scene of each chapter and of each thumbnail. The browser draws the video, the article, the slides and the stills from these scenes, when it shows them. So all views show the same video.
- **The thumbnail in a list is a PNG file.** It is the one exception. A list shows many videos in small boxes, so one small picture is sharp enough. The browser then loads only the pictures near the view, and a list does not wait for the engine. The large box of the player draws the scene of the thumbnail, so it is sharp at each size.

## The command finds the errors

- `aula build` and `aula export` check the videos before they write.
- **A failed check stops the whole site.** A site with a video left out would have links that do not work.
- A warning stops the output only when the project makes warnings errors.
- `aula check <chapter>` checks one chapter while others are not complete.
