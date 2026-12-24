# ADR 04: A site is static files

`aula build` writes a site: pages, the player and one bundle for each video, as plain files. Any static file server serves it. There is no server of aula: an agent that shows a video on a computer builds the site and starts a file server on its folder. What the person sees there is the published site.

[siteFiles](../../packages/aula-cli/src/build.ts) makes one map of paths, media types and bytes. `aula build` writes it to disk.

## What the browser builds

The [site engine](../../crates/aula-site/) supplies the paths for the site list, pages and bundles. Each route has an HTML page so a direct link works on a static host. Within the app, the router changes the URL without restarting the engine and narrator.

Each video bundle of a dynamic site contains a manifest, code and imported media. The browser runs that code to make the article, slides, stills and playback on demand. A card loads only the entry and its [lazy thumbnail](16-lazy-entries.md). This keeps derived views in sync with the video and avoids rendering every paragraph at publication.

## What depends on the host

- A page whose browser speaks needs cross-origin isolation. A static host cannot send its headers, so the service worker of the site adds them. [A prebuilt site](64-a-player-is-dynamic-or-prebuilt.md) needs no isolation.
- `aula build` [checks the publication](10-the-command-catches-the-browser-reports.md). Its base path and copies of [CDN files](38-asset-host.md) depend on the target host.
- A host can request metadata and thumbnail PNGs alongside the site. These are separate outputs of the [build contract](36-cloud-v1-build-contract.md). aula-cloud keeps results for each [build](39-cloud-build-states.md) and makes the narration before playback.
