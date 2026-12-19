---
"@beff/aula-cloud": minor
"@beff/aula-cli": minor
---

aula-cloud keeps no list of players by aula version. Each build stores the player files that its own `aula site` wrote, and R2 keeps one copy of each file (`blobs/<sha256>`, `players/<player id>.json`). So 100 builds with the same aula share one engine, and an aula version that npm does not have builds too. The card loads the player at `/public/player/<player id>/`.

The Worker is a mirror of aula's host for the hosted files: it gets a file the first time that it needs it, and checks its SHA-256. A build gets each hosted file that its site names before it passes, so a video plays when aula's host is down. A repository of another language fails before `aula check`.

With `"cloud"` in `aula.json`, aula loads a hosted file from the same path on the app as on aula's host.

`@beff/aula-player` is not published to npm any more: the CLI holds the web player.

An install must be deleted and deployed again: the R2 layout changed.
