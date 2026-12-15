# aula-player

The web app of aula: the player, the build of a video in the browser, and the narrator in the browser. It is a shell. It has the DOM, the audio and the workers, and it asks the core packages for every decision.

Its one build (`vite build`, `src/main.ts`) is the page of the sites of `aula site`, which `aula web` serves too (ADR 04). The page reads its files from the site root: the site bundle (`bundle-<build id>.json`, named from the entry chunk), `media/` and, in `aula web`, the change events. The build writes into `packages/aula-cli/web/site/`.
