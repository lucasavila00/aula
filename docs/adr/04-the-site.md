# ADR 04: A site is static files

`aula build` writes a site: pages, the player and the media files of each video, as plain files. Any static file server serves it. There is no server of aula: an agent that shows a video on a computer builds the site and starts a file server on its folder. What the person sees there is the published site.

[site_files](../../crates/aula-site/src/files.rs) makes one list of paths and what each file has. [`aula build`](../../crates/aula-runtime/src/checking/building.rs) writes it to disk.

## What the browser draws

The [site engine](../../crates/aula-site/) supplies the paths for the site list, the pages and the media files. Each route has an HTML page so a direct link works on a static host. Within the app, the router changes the URL without restarting the workers.

The build saves the scene of each chapter and of each thumbnail ([ADR 64](64-a-player-is-dynamic-or-prebuilt.md)), and makes no picture of them. The browser paints the article, the slides, the stills and the playback from these scenes, on demand. A card loads only the scene of its [thumbnail](16-lazy-entries.md). So all views show the same video, and a site has no picture of each paragraph.

## What depends on the host

- A page needs no special header: any static host can serve a site.
- `aula build` [checks the publication](10-the-command-catches-the-browser-reports.md). Its base path and copies of [CDN files](38-asset-host.md) depend on the target host.
- A host can request metadata and thumbnail PNGs alongside the site. These are separate outputs of the [build contract](36-cloud-v1-build-contract.md). aula-cloud keeps results for each [build](39-cloud-build-states.md) and makes the narration before playback.
