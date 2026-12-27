# ADR 04: A site is static files, and only a correct video gets one

`aula build` writes a site: the pages, the player and the files of each video.

- **Any static file server serves a site**, with no special header. There is no server of aula.
- **Each route has an HTML page**, so a direct link works.
- **The build makes no picture for the pages.** It saves the scene of each chapter and of each thumbnail. The browser draws the video, the article, the slides and the stills from these scenes, when it shows them. So all views show the same video.

## The command finds the errors

- `aula build` and `aula export` check the videos before they write.
- **A failed check stops the whole site.** A site with a video left out would have links that do not work.
- A warning stops the output only when the project makes warnings errors.
- `aula check <chapter>` checks one chapter while others are not complete.
