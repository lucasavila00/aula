---
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

Each video of a site is a bundle folder that plays from any URL. `aula site` and `aula web` write `site-<build>.json` (the list of the videos) and, for each video, `<video>/aula-bundle.json` (the manifest, with the SHA-256 of each file), `<video>/code/` and `<video>/media/`. The root-wide `bundle-<build>.json`, `code/` and `media/` are gone. The player reads the manifest and refuses another format or another version of aula.
