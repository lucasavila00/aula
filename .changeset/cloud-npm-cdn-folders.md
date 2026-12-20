---
"@beff/aula-cloud": minor
"@beff/aula-cli": minor
"@beff/aula-method": minor
---

aula-cloud stores and serves each file of a site by the first folder of its path. The player in `aula-npm/` is public at `/aula-npm/<id>/` and at `aula-npm/` of each site. aula's CDN files are public at `/aula-cdn/<key>` on the app and the media origin. Every other path is behind sign-in. In R2, the player is at `npm/blobs/<sha256>` and `npm/<id>.json`, and a CDN file at `cdn/<key>`.

The metadata file of `aula site --json-metadata` (contract 1) names the player as `npm` (`id` and `lite`) and the CDN files as `cdn`. The host data `aula-host.json` names the base URL of the CDN files as `cdn`. A build sends `aula-npm/` only when the install does not have the player `npm.id`, and the Worker refuses a player whose files do not have that id. With `cloud` in `aula.json`, the CLI and the pages load the CDN files from `<cloud>/aula-cdn/<key>`.
