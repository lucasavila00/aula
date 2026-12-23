---
"@beff/aula-cli": minor
---

`aula build --json-metadata` writes pages only for the videos, and the web app of aula-cloud shows the playlists. The player in the frame of aula-cloud shows one video and has no link to another page.

- **The build**: with `--json-metadata`, the site has no page at its root and no page of a series. The metadata file is of contract 2: each series has its `id` and its `description`, and `warnings`, `rule` and `titleSeconds` are always there.
- **The web app**: a bar over each video has the name of its playlist and the place of the video in it. The name opens the new page of the playlist. A move between videos is a move of the web app, so the address, Back and a reload are always of the video that the person sees.
- **The addresses**: a playlist has an address in the web app, for the published videos and for a commit. A link `/r/<repository>/@<commit>/` with no video is not found.

An aula-cloud install must be reset, and each of its repositories must use this version of `@beff/aula-cli`. A move from one video to another loads the player again. The site of `aula build` for a static host keeps its pages.
